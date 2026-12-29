"use strict";

const BASE_URL = "https://automatio.ai";
const POLL_INTERVAL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 300_000;

/** The states in which a task no longer changes by itself. */
const FINISHED = ["completed", "failed", "cancelled", "awaiting_input"];

const CANCELED = "The execution was canceled";

class AutomatioError extends Error {
	constructor(message, status) {
		super(message);
		this.name = "AutomatioError";
		this.status = status;
	}
}

async function automatioRequest({ apiKey, signal }, method, path, body) {
	let response;
	let text;
	try {
		response = await fetch(`${BASE_URL}${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${apiKey}`,
				...(body ? { "Content-Type": "application/json" } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
		});
		text = await response.text();
	} catch (error) {
		if (signal?.aborted) throw new AutomatioError(CANCELED);
		throw new AutomatioError(
			error.name === "TimeoutError" ? "Automatio did not answer in time" : "Could not reach Automatio",
		);
	}

	let answer;
	try {
		answer = JSON.parse(text);
	} catch {
		answer = undefined;
	}

	if (!response.ok || !answer) {
		// Automatio says what was refused (`error`) and where it is fixed (`remedy.action`).
		const message =
			typeof answer?.error === "string" ? answer.error : `Automatio answered with status ${response.status}`;
		const action = typeof answer?.remedy?.action === "string" ? `\n${answer.remedy.action}` : "";
		throw new AutomatioError(`${message}${action}`, response.status);
	}
	return answer;
}

/** Call one Automatio tool. The answer is `{ success, data, automatio }`. */
async function callTool(client, tool, params) {
	const response = await automatioRequest(client, "POST", "/api/v1/query", { tool, params });
	if (response.success === false || !response.data) {
		throw new AutomatioError(typeof response.error === "string" ? response.error : "Automatio returned no data");
	}
	return { data: response.data, creditsCharged: response.automatio?.credits_charged ?? null };
}

async function getTask(client, taskId) {
	const job = await automatioRequest(client, "GET", `/api/v1/agent/${encodeURIComponent(taskId)}`);
	return {
		taskId: job.jobId,
		status: job.status,
		result: job.result ?? null,
		creditsSpent: job.creditsSpent ?? 0,
		...(job.awaitingInput ? { awaitingInput: job.awaitingInput } : {}),
		...(job.resultWithheld ? { resultWithheld: job.resultWithheld } : {}),
	};
}

function pause(ms, signal) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new AutomatioError(CANCELED));
		const stop = () => {
			clearTimeout(timer);
			reject(new AutomatioError(CANCELED));
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", stop);
			resolve();
		}, ms);
		signal?.addEventListener("abort", stop, { once: true });
	});
}

/** Look at the task every few seconds until it ends or the time is up. */
async function waitForTask(client, taskId, maxWaitMs) {
	const deadline = Date.now() + maxWaitMs;
	for (;;) {
		const task = await getTask(client, taskId);
		if (FINISHED.includes(task.status)) return { ...task, timedOut: false };
		if (Date.now() + POLL_INTERVAL_MS > deadline) return { ...task, timedOut: true };
		await pause(POLL_INTERVAL_MS, client.signal);
	}
}

module.exports = { AutomatioError, automatioRequest, callTool, getTask, waitForTask };
