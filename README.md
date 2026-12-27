# APIMaster MCP

Connect Claude Code, Codex, or another MCP client to [APIMaster](https://apimaster.ai/). List the models available to your account, generate an image or video, and recover existing jobs. Generation uses your APIMaster balance.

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

### Try it

- **Check the connection.** “Use APIMaster to list the available image models. Don't generate anything yet.”
- **Generate an image.** “Pick an image model available to my account and show me its price before generating one image of a paper boat on a pond. Wait for my approval.”
- **Submit and recover a video.** “Help me choose a model for a short video of a paper boat on a river. Show me the price first. After I approve, submit once, save the task ID, and use that ID to check the result.”

Check current model pricing on the [APIMaster marketplace](https://apimaster.ai/) before approving generation. Keep the original request key and task ID so you can check the same job after a disconnect.

## Local stdio connector

The source in this repository is a small, independent connector using the public APIMaster API. It requires Node.js 22+ and a personal [APIMaster API key](https://apimaster.ai/console/keys). Use the hosted option above if you prefer OAuth.

From a checkout, run `npm ci --ignore-scripts`. Configure your MCP client to launch:

```text
node /absolute/path/to/checkout/bin/apimaster-mcp.mjs
```

Pass `APIMASTER_API_KEY` to the process through the client's local environment or secret store. Keep it out of terminal arguments, prompts, and shared configuration. The connector starts with model and result lookups available. Set `APIMASTER_ENABLE_GENERATION=1` in the same process environment to enable the two billable tools. The generation tools require an explicit confirmation field, and the MCP client controls interactive approval. Use a dedicated API key with model and quota limits.

| Tool | Purpose |
| --- | --- |
| `apimaster_list_models` | List models visible to the key, in pages of 100. |
| `apimaster_generate_image` | Submit one billable, synchronous text-to-image request. |
| `apimaster_get_image` | Recover the original image API response by request key. The connector displays HTTPS image URLs when supplied by the API. |
| `apimaster_create_video` | Submit one billable text-to-video task. |
| `apimaster_get_video` | Look up a video by task ID and show the protected APIMaster content endpoint when completed. |

Use the API guide for image responses returned as Base64, async image task IDs, or protected video downloads. Treat output URLs as private when they contain signed parameters. Model-specific capabilities and billing depend on the API model. [Images API](https://apimaster.ai/docs/en/api/images) · [Videos API](https://apimaster.ai/docs/en/api/videos)

See [SECURITY.md](SECURITY.md) for credential and recovery details. Run `npm test` to exercise the local MCP protocol and billing guards using simulated responses.
