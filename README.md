<p align="center"><img src="https://automatio.ai/icons/icon_180x180.png" width="80" alt="Automatio logo"></p>

# @automatio-ai/node-red-contrib-automatio

These are the official Node-RED nodes for [Automatio](https://automatio.ai), an AI agent platform. They let you give work to an AI agent, search the web, read pages and take screenshots in your Node-RED flows.

[Node-RED](https://nodered.org/) is a low-code tool for event-driven applications.

[Installation](#installation) · [Nodes](#nodes) · [Credentials](#credentials) · [Usage](#usage) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

In the Node-RED editor, open the menu, then **Manage palette**, the **Install** tab, and search for `@automatio-ai/node-red-contrib-automatio`. Or run this in your Node-RED user directory (usually `~/.node-red`) and restart Node-RED:

```bash
npm install @automatio-ai/node-red-contrib-automatio
```

## Nodes

| Node | Operation | What it does |
|---|---|---|
| automatio task | Run | Give the agent a goal in plain words. The node can wait for the result, or return the task ID at once. A task spends your Automatio credits. |
| automatio task | Get | Get the status and the result of a task. |
| automatio web page | Read | Get the main content of a page as Markdown. |
| automatio web page | Screenshot | Get a link to a picture of a page: desktop, tablet or mobile, first screen or full page. |
| automatio web search | Search | Search the web. `msg.payload` is a list of results. |

Each node has its own help in the editor's sidebar. Example flows are under **Import**, then **Examples**. The largest one, *watch pages and report what changed*, reads a list of pages every morning, compares each with its last copy, and sends a short report only for a page that changed.

## Credentials

1. Sign up at [automatio.ai](https://automatio.ai) if you have no account.
2. Open **Integrations**, then the **API Keys** tab, and press **Generate Key**. For the task node, tick **Agent runs**. For the web search and web page nodes, tick **Data tools** as well. A key with nothing ticked calls the data tools only.
3. Set **Max credits per job** and a **Spend budget** if you want the key to stop at a limit.
4. In Node-RED, add an Automatio node, create an **Automatio account** and paste the key. Node-RED stores it with your flow credentials, not in the flow file. A wrong key shows as an error on the first message.

Calls are paid with the credits of your Automatio account. Every operation returns what it cost, except search, which returns the results only. Prices are in the [API reference](https://automatio.ai/api-docs).

## Usage

**Run a task and use its result.** Add the *automatio task* node, choose *Run a task*, and write the goal:

> Find the three newest articles about heat pumps and write one sentence about each.

The node sends on:

```json
{
  "taskId": "…",
  "status": "completed",
  "result": "…",
  "creditsSpent": 42,
  "timedOut": false
}
```

- **Values from the message.** A field left blank in the node is read from the message: the goal from `msg.goal` or `msg.payload`, the page from `msg.url` or `msg.payload`, the search from `msg.query` or `msg.payload`, the task ID from `msg.taskId` or `msg.payload`.
- **Long tasks.** The node waits up to 15 minutes. Change that with *Max Wait (Minutes)*. A task that takes longer keeps running: `msg.payload.timedOut` is then `true`, and *Get a task* reads the result later. A redeploy stops the waiting, not the task.
- **Follow-up tasks.** Put the `taskId` of an earlier task in *Continue Task ID* or `msg.conversationId`, and the agent knows what was done in it.
- **Repeats.** Every message starts a new task. To make a repeated message safe, set `msg.idempotencyKey`: the same key never starts the same task twice.
- **Status.** `completed`, `failed`, `cancelled`, `awaiting_input` or `running`. A failed task is an error.
- **Errors.** A Catch node receives them, with Automatio's message in `msg.error.message` and the HTTP status in `msg.statusCode`.

## Compatibility

Needs Node-RED 3.0 or newer on Node.js 20.3 or newer. The package has no runtime dependencies.

## Development

```bash
npm ci
npm run lint
npm test
```

The tests need Node.js 22.9 or newer, as Node-RED 5 does.

## Resources

- [Automatio API reference](https://automatio.ai/api-docs)
- [Node-RED documentation](https://nodered.org/docs/)
- Questions: support@automatio.ai or [an issue](https://github.com/automatio-co/node-red-contrib-automatio/issues)

## License

[MIT](LICENSE.md)
