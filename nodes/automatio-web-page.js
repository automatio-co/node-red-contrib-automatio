const { callTool } = require("../lib/client");
const { register, read } = require("../lib/node");

module.exports = function (RED) {
	register(RED, "automatio-web-page", async (client, config, msg) => {
		const url = read("URL", config.url, msg.url, msg.payload);
		const screenshot = config.operation === "screenshot";
		const { data, creditsCharged } = await callTool(client, screenshot ? "web_screenshot" : "web_read_url", {
			url,
			...(screenshot && config.device ? { device: config.device } : {}),
			...(screenshot && config.fullPage ? { fullPage: true } : {}),
			...(screenshot && config.darkMode ? { darkMode: true } : {}),
		});
		return { ...data, creditsCharged };
	});
};
