const { randomUUID } = require("node:crypto");
const { automatioRequest, getTask, waitForTask } = require("../lib/client");
const { register, read } = require("../lib/node");

module.exports = function (RED) {
	register(RED, "automatio-task", async (client, config, msg, node) => {
		if (config.operation === "get") {
			const taskId = read("task ID", config.taskId, msg.taskId, msg.payload);
			const task = await getTask(client, taskId);
			msg.taskId = task.taskId;
			return task;
		}

		const goal = read("goal", config.goal, msg.goal, msg.payload);
		const conversationId = config.conversationId || msg.conversationId;
		const started = await automatioRequest(client, "POST", "/api/v1/agent", {
			goal,
			// A new key for each message: send msg.idempotencyKey to make a repeat safe.
			idempotencyKey: msg.idempotencyKey || `nodered-${randomUUID()}`,
			...(conversationId ? { conversationId } : {}),
		});
		msg.taskId = started.jobId;
		if (config.waitForResult === false) return { taskId: started.jobId, status: started.status };

		node.status({ fill: "blue", shape: "dot", text: "waiting for the task" });
		const minutes = Math.min(Math.max(Number(config.maxWaitMinutes) || 15, 1), 120);
		const task = await waitForTask(client, started.jobId, minutes * 60_000);
		if (task.status === "failed") {
			throw new Error(`The task failed\n${task.result ?? "Automatio gave no reason."} (task ${task.taskId})`);
		}
		return task;
	});
};
