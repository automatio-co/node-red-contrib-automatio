const { callTool } = require("../lib/client");
const { register, read } = require("../lib/node");

module.exports = function (RED) {
	register(RED, "automatio-web-search", async (client, config, msg) => {
		const query = read("query", config.query, msg.query, msg.payload);
		const { data } = await callTool(client, "web_search", {
			query,
			...(config.country ? { country: config.country } : {}),
			...(config.language ? { language: config.language } : {}),
		});
		return (data.results ?? []).map((result, index) => ({
			position: index + 1,
			title: result.title,
			url: result.url,
			description: result.description,
			...(result.date ? { date: result.date } : {}),
		}));
	});
};
