const { test, mock, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const helper = require("node-red-node-test-helper");
const { fakeAutomatio } = require("./fake-automatio");
const { waitForTask } = require("../lib/client");

const nodes = ["config", "task", "web-page", "web-search"].map((n) => require(`../nodes/automatio-${n}.js`));
const KEY = "test-key";

helper.init(require.resolve("node-red"));
before(() => new Promise((resolve) => helper.startServer(resolve)));
after(() => new Promise((resolve) => helper.stopServer(resolve)));
afterEach(() => helper.unload());

/** Load one node with a key, send one message, and return what came out or the error. */
async function load(type, config, apiKey = KEY) {
	await helper.load(
		nodes,
		[
			{ id: "f1", type: "tab" },
			{ id: "a1", type: "automatio-config", z: "f1" },
			{ id: "n1", type, z: "f1", account: "a1", ...config, wires: [["out"]] },
			{ id: "out", type: "helper", z: "f1" },
		],
		apiKey ? { a1: { apiKey } } : {},
	);
	const node = helper.getNode("n1");
	return {
		node,
		send(msg) {
			return new Promise((resolve) => {
				const finish = (result) => {
					helper.getNode("out").removeAllListeners("input");
					node.removeAllListeners("call:error");
					resolve(result);
				};
				helper.getNode("out").on("input", (out) => finish({ out }));
				node.on("call:error", (call) => finish({ error: call.firstArg, msg }));
				node.receive(msg);
			});
		},
	};
}
const run = async (type, config, msg) => (await load(type, config)).send(msg);
const message = (error) => error.message ?? String(error);

test("search gives one entry for each result and keeps the message", async (t) => {
	const calls = await fakeAutomatio(t, [
		[200, { success: true, data: { results: [
			{ title: "A", url: "https://a.example", description: "x", content: "", date: "Dec 8, 2026" },
			{ title: "B", url: "https://b.example", description: "y", content: "" },
		] }, automatio: { credits_charged: 1 } }],
	]);
	const { out } = await run("automatio-web-search", { country: "de" }, { payload: "heat pumps", topic: "kept" });
	assert.deepEqual(calls[0].body, { tool: "web_search", params: { query: "heat pumps", country: "de" } });
	assert.equal(calls[0].authorization, `Bearer ${KEY}`);
	assert.equal(out.topic, "kept");
	assert.deepEqual(out.payload, [
		{ position: 1, title: "A", url: "https://a.example", description: "x", date: "Dec 8, 2026" },
		{ position: 2, title: "B", url: "https://b.example", description: "y" },
	]);
});

test("reading a page returns its content and what it cost", async (t) => {
	const calls = await fakeAutomatio(t, [
		[200, { success: true, data: { title: "Example Domain" }, automatio: { credits_charged: 1 } }],
	]);
	const { out } = await run("automatio-web-page", { operation: "read", url: "https://example.com" }, { payload: 5 });
	assert.equal(calls[0].body.tool, "web_read_url");
	assert.deepEqual(out.payload, { title: "Example Domain", creditsCharged: 1 });
});

test("a screenshot sends only the options that were set", async (t) => {
	const calls = await fakeAutomatio(t, [
		[200, { success: true, data: { screenshotUrl: "https://img.example/1.png" }, automatio: { credits_charged: 2 } }],
	]);
	const { out } = await run(
		"automatio-web-page",
		{ operation: "screenshot", url: "", device: "", fullPage: true, darkMode: false },
		{ url: "https://example.com" },
	);
	assert.deepEqual(calls[0].body, { tool: "web_screenshot", params: { url: "https://example.com", fullPage: true } });
	assert.equal(out.payload.screenshotUrl, "https://img.example/1.png");
});

test("get task encodes the id and returns the task", async (t) => {
	const calls = await fakeAutomatio(t, [[200, { jobId: "a/b", status: "completed", result: "Done", creditsSpent: 4 }]]);
	const { out } = await run("automatio-task", { operation: "get" }, { taskId: "a/b" });
	assert.equal(calls[0].path, "/api/v1/agent/a%2Fb");
	assert.deepEqual(out.payload, { taskId: "a/b", status: "completed", result: "Done", creditsSpent: 4 });
});

test("run without waiting returns the task id, and each message has its own key", async (t) => {
	const calls = await fakeAutomatio(t, [[202, { jobId: "job-1", status: "running" }]]);
	const { send } = await load("automatio-task", { operation: "run", waitForResult: false });
	const { out } = await send({ payload: "Do it" });
	await send({ payload: "Do it" });
	await send({ payload: "Do it", idempotencyKey: "mine" });
	assert.deepEqual(out.payload, { taskId: "job-1", status: "running" });
	assert.equal(out.taskId, "job-1");
	assert.notEqual(calls[0].body.idempotencyKey, calls[1].body.idempotencyKey);
	assert.equal(calls[2].body.idempotencyKey, "mine");
});

/** Move the mocked clock until the promise settles. */
async function withClock(promise) {
	let done = false;
	const settled = promise.finally(() => (done = true));
	while (!done) {
		await new Promise(setImmediate);
		mock.timers.tick(500);
	}
	return settled;
}

test("run waits until the task ends", async (t) => {
	await fakeAutomatio(t, [
		[202, { jobId: "job-1", status: "running" }],
		[200, { jobId: "job-1", status: "running" }],
		[200, { jobId: "job-1", status: "completed", result: "Done", creditsSpent: 12 }],
	]);
	const { send } = await load("automatio-task", { operation: "run", goal: "Do it", waitForResult: true });
	mock.timers.enable({ apis: ["setTimeout", "Date"] });
	t.after(() => mock.timers.reset());
	const { out } = await withClock(send({}));
	assert.deepEqual(out.payload, {
		taskId: "job-1", status: "completed", result: "Done", creditsSpent: 12, timedOut: false,
	});
});

test("run gives up waiting at the limit and says so", async (t) => {
	const calls = await fakeAutomatio(t, [
		[202, { jobId: "job-1", status: "running" }],
		[200, { jobId: "job-1", status: "running" }],
	]);
	const { send } = await load("automatio-task", { operation: "run", goal: "Do it", maxWaitMinutes: 1 });
	mock.timers.enable({ apis: ["setTimeout", "Date"] });
	t.after(() => mock.timers.reset());
	const { out } = await withClock(send({}));
	assert.equal(out.payload.timedOut, true);
	assert.equal(out.payload.taskId, "job-1");
	assert.ok(calls.length <= 14, `${calls.length} calls in one minute`);
});

test("closing the node stops the waiting", async (t) => {
	await fakeAutomatio(t, [
		[202, { jobId: "job-1", status: "running" }],
		[200, { jobId: "job-1", status: "running" }],
	]);
	const { node, send } = await load("automatio-task", { operation: "run", goal: "Do it" });
	const started = Date.now();
	const pending = send({});
	setTimeout(() => node.close(), 200); // what a redeploy does
	const { error } = await pending;
	assert.match(message(error), /The execution was canceled/);
	assert.ok(Date.now() - started < 3000);
});

test("waiting does not start when already canceled", async (t) => {
	await fakeAutomatio(t, [[200, { jobId: "j", status: "running" }]]);
	const signal = AbortSignal.abort();
	await assert.rejects(waitForTask({ apiKey: KEY, signal }, "j", 60_000), /The execution was canceled/);
});

test("a failed task is an error that names the task", async (t) => {
	await fakeAutomatio(t, [
		[202, { jobId: "job-9", status: "running" }],
		[200, { jobId: "job-9", status: "failed", result: null }],
	]);
	const { error, msg } = await run("automatio-task", { operation: "run", goal: "Do it" }, {});
	assert.equal(message(error), "The task failed\nAutomatio gave no reason. (task job-9)");
	assert.equal(msg.taskId, "job-9");
});

const EVERY_OPERATION = [
	["automatio-task", { operation: "run", goal: "Do it" }],
	["automatio-task", { operation: "get", taskId: "job-1" }],
	["automatio-web-page", { operation: "read", url: "https://example.com" }],
	["automatio-web-page", { operation: "screenshot", url: "https://example.com" }],
	["automatio-web-search", { query: "x" }],
];

for (const [name, status, answer, expected] of [
	["a wrong key", 401, { error: "API key not found or revoked" }, "API key not found or revoked"],
	[
		"out of credits",
		402,
		{ error: "Not enough credits", remedy: { action: "Credits are added on the plans page." } },
		"Not enough credits\nCredits are added on the plans page.",
	],
]) {
	test(`${name} is an error in every operation`, async (t) => {
		await fakeAutomatio(t, [[status, answer]]);
		for (const [type, config] of EVERY_OPERATION) {
			const { error, msg } = await run(type, config, {});
			assert.equal(message(error), expected, `${type} ${config.operation}`);
			assert.equal(msg.statusCode, status);
			await helper.unload();
		}
	});
}

test("a request that gets no answer times out", async (t) => {
	await fakeAutomatio(t, ["hang"]);
	const { send } = await load("automatio-web-page", { operation: "read", url: "https://example.com" });
	const realTimeout = AbortSignal.timeout.bind(AbortSignal);
	const timeout = t.mock.method(AbortSignal, "timeout", () => realTimeout(100));
	const { error } = await send({});
	assert.equal(message(error), "Automatio did not answer in time");
	assert.equal(timeout.mock.calls[0].arguments[0], 300_000);
});

test("a tool that fails inside a 200 answer is an error", async (t) => {
	await fakeAutomatio(t, [[200, { success: false, error: "Page not found" }]]);
	const { error } = await run("automatio-web-page", { operation: "read", url: "https://x.example" }, {});
	assert.equal(message(error), "Page not found");
});

test("a missing value and a missing key are named, and nothing is called", async (t) => {
	const calls = await fakeAutomatio(t, []);
	const first = await run("automatio-web-search", {}, {});
	assert.equal(message(first.error), "No query: set it in the node or send it in the message");
	await helper.unload();
	const { send } = await load("automatio-web-search", { query: "x" }, null);
	const second = await send({});
	assert.equal(message(second.error), "No API key: add one in the node's Automatio account");
	assert.equal(calls.length, 0);
});

test("every example flow uses only nodes of this package and core nodes, with a comment", () => {
	const { readdirSync, readFileSync } = require("node:fs");
	const used = new Set();
	for (const file of readdirSync("examples")) {
		const flow = JSON.parse(readFileSync(`examples/${file}`));
		assert.ok(flow.some((n) => n.type === "comment"), file);
		for (const n of flow) {
			assert.match(n.type, /^(comment|inject|debug|split|change|function|catch|automatio-.+)$/);
			used.add(n.type);
		}
	}
	for (const type of ["task", "web-page", "web-search"]) assert.ok(used.has(`automatio-${type}`));
});

test("the page watcher saves a first copy, stays quiet without a change, and asks about changed lines only", () => {
	const { readFileSync } = require("node:fs");
	const nodes = JSON.parse(readFileSync("examples/watch pages and report what changed.json"));
	const store = {};
	const flow = { get: (key) => store[key], set: (key, value) => (store[key] = value) };
	const node = { status() {}, error() {}, warn() {} };
	const run = (name, msg) => new Function("msg", "flow", "node", nodes.find((n) => n.name === name).func)(msg, flow, node);
	const url = "https://example.com/a.b";
	const page = (content) => ({ url, payload: { content } });

	assert.match(run("Compare with the last copy", page("one\n\ntwo"))[1].payload, /^First copy saved/);
	assert.match(run("Compare with the last copy", page("one\ntwo"))[1].payload, /^No change/);
	const [changed, quiet] = run("Compare with the last copy", page("one\nthree"));
	assert.equal(quiet, null);
	assert.match(changed.goal, /NEW LINES\nthree\n\nREMOVED LINES\ntwo$/);
	assert.deepEqual(store.copies[url], ["one", "two"]);
	assert.equal(run("Save the new copy", { ...changed, payload: { status: "failed" } }), null);
	assert.deepEqual(store.copies[url], ["one", "two"]);
	const report = run("Save the new copy", { ...changed, payload: { status: "completed", result: "r", creditsSpent: 1 } });
	assert.equal(report.payload, "r");
	assert.deepEqual(store.copies[url], ["one", "three"]);
});
