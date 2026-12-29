module.exports = function (RED) {
	function AutomatioConfigNode(config) {
		RED.nodes.createNode(this, config);
		this.name = config.name;
	}
	RED.nodes.registerType("automatio-config", AutomatioConfigNode, {
		credentials: { apiKey: { type: "password" } },
	});
};
