/** A local server that stands in for automatio.ai, with scripted answers. */
const http = require("node:http");

const ORIGIN = "https://automatio.ai";

async function fakeAutomatio(t, answers) {
	const calls = [];
	const server = http.createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => (body += chunk));
		request.on("end", () => {
			calls.push({
				method: request.method,
				path: request.url,
				authorization: request.headers.authorization,
				body: body ? JSON.parse(body) : undefined,
			});
			const answer = answers.length > 1 ? answers.shift() : answers[0];
			if (answer === "hang") return;
			const [status, json] = answer ?? [500, { error: "unexpected call" }];
			response.writeHead(status, { "Content-Type": "application/json" });
			response.end(typeof json === "string" ? json : JSON.stringify(json));
		});
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const local = `http://127.0.0.1:${server.address().port}`;
	const realFetch = globalThis.fetch;
	globalThis.fetch = (url, init) => {
		if (!String(url).startsWith(ORIGIN)) throw new Error(`unexpected origin: ${url}`);
		return realFetch(String(url).replace(ORIGIN, local), init);
	};
	t.after(() => {
		globalThis.fetch = realFetch;
		server.closeAllConnections();
		server.close();
	});
	return calls;
}

module.exports = { fakeAutomatio };
