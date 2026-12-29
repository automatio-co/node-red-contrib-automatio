"use strict";

/** What every Automatio node does around its one operation: key, status, errors, redeploys. */
function register(RED, type, operate) {
	function AutomatioNode(config) {
		RED.nodes.createNode(this, config);
		const node = this;
		const account = RED.nodes.getNode(config.account);
		// A redeploy or a shutdown ends the requests and the waiting.
		const closing = new AbortController();
		let running = 0;

		node.on("input", async (msg, send, done) => {
			running++;
			node.status({ fill: "blue", shape: "dot", text: "working" });
			try {
				const apiKey = account?.credentials?.apiKey;
				if (!apiKey) throw new Error("No API key: add one in the node's Automatio account");
				msg.payload = await operate({ apiKey, signal: closing.signal }, config, msg, node);
				send(msg);
				if (--running === 0) node.status({});
				done();
			} catch (error) {
				running--;
				if (error.status) msg.statusCode = error.status;
				node.status({ fill: "red", shape: "ring", text: error.message.split("\n")[0].slice(0, 40) });
				done(error);
			}
		});

		node.on("close", () => closing.abort());
	}
	RED.nodes.registerType(type, AutomatioNode);
}

/** The value set in the node, else the one the message carries. */
function read(name, ...candidates) {
	const value = candidates.find((candidate) => typeof candidate === "string" && candidate.trim() !== "");
	if (value === undefined) throw new Error(`No ${name}: set it in the node or send it in the message`);
	return value;
}

module.exports = { register, read };
