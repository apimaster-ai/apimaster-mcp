# APIMaster MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-apimaster-ai-apimaster-mcp-2a19d365/badge.svg)](https://www.tensorblock.co/mcp/servers/github-apimaster-ai-apimaster-mcp-2a19d365)

Connect Claude Code, Codex, Cursor, or another MCP client to [APIMaster](https://apimaster.ai/). List the models available to your account, generate an image or video, and recover existing jobs. Generation uses your APIMaster balance.

## Hosted MCP (recommended)

Use the [APIMaster MCP setup guide](https://apimaster.ai/mcp/setup) to connect to `https://apimaster.ai/mcp` and authorize in your browser. The hosted service uses OAuth. You can manage connected clients from the setup page.

**Claude Code**

```sh
claude mcp add --transport http --scope user apimaster https://apimaster.ai/mcp
```

In Claude Code, open `/mcp`, select **apimaster**, and choose **Authenticate**.

**Codex CLI**

```sh
codex mcp add apimaster --url https://apimaster.ai/mcp
codex mcp login apimaster
```

Complete the browser sign-in. Use `codex mcp list` to check the configuration, then open a session and try the first prompt below.

**Cursor**

Add the following to your user MCP configuration, or load this repository's [Cursor plugin](.cursor-plugin/plugin.json). Start the connection in Cursor and complete the browser authorization.

```json
{
  "mcpServers": {
    "apimaster": {
      "url": "https://apimaster.ai/mcp"
    }
  }
}
```

[Setup and connected clients](https://apimaster.ai/mcp/setup) · [Claude Desktop and VS Code guide](https://apimaster.ai/docs/guides/apimaster-mcp)

### Try it

- **Check the connection.** “Use APIMaster to list the available image models. Don't generate anything yet.”
- **Generate an image.** “Pick an image model available to my account and show me its price before generating one image of a paper boat on a pond. Wait for my approval.”
- **Submit and recover a video.** “Help me choose a model for a short video of a paper boat on a river. Show me the price first. After I approve, submit once, save the task ID, and use that ID to check the result.”

Check current model pricing on the [APIMaster marketplace](https://apimaster.ai/) before approving generation. Keep the original request key and task ID so you can check the same job after a disconnect.

## Local stdio connector

The source in this repository is a small, independent connector using the public APIMaster API. It requires Node.js 22.12 or later and a personal [APIMaster API key](https://apimaster.ai/console/keys). Use the hosted option above if you prefer OAuth.

Download `apimaster-mcp-0.1.1.tgz` and `SHA256SUMS` from the [GitHub release](https://github.com/apimaster-ai/apimaster-mcp/releases/tag/v0.1.1). On macOS, run `shasum -a 256 -c SHA256SUMS`. On Linux, run `sha256sum --check SHA256SUMS`. After the checksum matches, install into a dedicated prefix:

```sh
npm install --prefix "$HOME/.local/share/apimaster-mcp" --ignore-scripts ./apimaster-mcp-0.1.1.tgz
```

Set your MCP client's command to the absolute path of `~/.local/share/apimaster-mcp/node_modules/.bin/apimaster-mcp`. On Windows, use the corresponding `apimaster-mcp.cmd`.

To run from a source checkout, use `npm ci --ignore-scripts` and configure your MCP client to launch:

```text
node /absolute/path/to/checkout/bin/apimaster-mcp.mjs
```

Pass `APIMASTER_API_KEY` to the process through the client's local environment or secret store. Keep it out of terminal arguments, prompts, and shared configuration. The connector starts with model and result lookups available. Set `APIMASTER_ENABLE_GENERATION=1` in the same process environment to enable the two billable tools. The generation tools require an explicit confirmation field, and the MCP client controls interactive approval. Use a dedicated API key with model and quota limits.

| Tool | Purpose |
| --- | --- |
| `apimaster_list_models` | List models visible to the key, in pages of 100. |
| `apimaster_generate_image` | Submit one billable text-to-image request. Set `asynchronous: true` for models that support the async API. |
| `apimaster_get_image` | Recover the stored image response by request key. |
| `apimaster_get_image_receipt` | Check the original submission status and customer net amount when supplied by the API. |
| `apimaster_get_image_task` | Check an async image task by task ID and the original model ID. Returns HTTPS result links when available. |
| `apimaster_create_video` | Submit one billable text-to-video task. |
| `apimaster_get_video` | Look up a video by task ID and show the protected APIMaster content endpoint when completed. |

Use the API guide for image responses returned as Base64, async image task IDs, or protected video downloads. Treat output URLs as private when they contain signed parameters. Model-specific capabilities and billing depend on the API model. [Images API](https://apimaster.ai/docs/en/api/images) · [Videos API](https://apimaster.ai/docs/en/api/videos)

### Docker

Build from a checkout. Configure the MCP client to run the container with stdin attached. Set `APIMASTER_API_KEY` in the client's environment so Docker can forward it by name.

```sh
docker build --tag apimaster-mcp:0.1.1 .
docker run --rm -i --read-only --cap-drop ALL --security-opt no-new-privileges \
  -e APIMASTER_API_KEY apimaster-mcp:0.1.1
```

When enabling generation, also forward `-e APIMASTER_ENABLE_GENERATION` and set that variable to `1` in the client's environment.

See [SECURITY.md](SECURITY.md) for credential and recovery details. Run `npm test` to exercise the local MCP protocol and billing guards using simulated responses.
