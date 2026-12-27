import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.mjs";

const fakeKey = "fixture-only";
const imageArgs = { model: "example-image", prompt: "A paper boat", requestKey: "fixture-image-1", confirmed: true };
const videoArgs = { model: "example-video", prompt: "A paper boat", requestKey: "fixture-video-1", confirmed: true };

async function setup(t, { allowGeneration, respond }) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, ...init });
    assert.ok(url.startsWith("https://apimaster.ai/v1/"));
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer " + fakeKey);
    return respond(url, init);
  });
  const [clientLink, serverLink] = InMemoryTransport.createLinkedPair();
  const server = createServer(fakeKey, { allowGeneration });
  const client = new Client({ name: "test", version: "1.0.0" });
  await server.connect(serverLink);
  await client.connect(clientLink);
  t.after(() => Promise.all([client.close(), server.close()]));
  return { client, calls };
}

function call(client, name, args) {
  return client.callTool({ name, arguments: args });
}

function data(result) {
  assert.notEqual(result.isError, true);
  return JSON.parse(result.content[0].text);
}

test("local generation is off by default and listing uses a read-only request", async t => {
  const { client, calls } = await setup(t, {
    respond: () => Response.json({
      data: [
        { id: "example-image", supported_endpoint_types: ["image-generation"], privateField: "omit" },
        { id: "example-video", supported_endpoint_types: ["openai-video"] },
      ],
    }),
  });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ["apimaster_get_image", "apimaster_get_image_receipt", "apimaster_get_image_task", "apimaster_get_video", "apimaster_list_models"]);
  const listing = data(await call(client, "apimaster_list_models", { kind: "image" }));
  assert.deepEqual(listing.models, [{ id: "example-image", image: true, video: false }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "GET");
});

test("paid tools require confirmation, then submit once and query the original result", async t => {
  const { client, calls } = await setup(t, {
    allowGeneration: true,
    respond: (url, init) => {
      if (url.endsWith("/images/generations")) {
        assert.deepEqual(JSON.parse(init.body), { model: imageArgs.model, prompt: imageArgs.prompt, n: 1 });
        assert.equal(init.headers["Idempotency-Key"], imageArgs.requestKey);
        return Response.json({ data: [{ url: "https://example.com/image.png" }] });
      }
      if (url.endsWith("/image-submissions/by-key/response")) {
        assert.equal(init.headers["Idempotency-Key"], imageArgs.requestKey);
        return Response.json({ data: [{ url: "https://example.com/image.png" }] });
      }
      if (url.endsWith("/videos")) {
        assert.equal(init.headers["Idempotency-Key"], videoArgs.requestKey);
        return Response.json({ data: [{ task_id: "example-task", status: "submitted" }] });
      }
      return Response.json({ id: "example-task", status: "completed", unrelated: "omit" });
    },
  });
  const rejected = await call(client, "apimaster_generate_image", { ...imageArgs, confirmed: false });
  assert.equal(rejected.isError, true);
  assert.equal(calls.length, 0);
  const image = data(await call(client, "apimaster_generate_image", imageArgs));
  assert.deepEqual(image.imageUrls, ["https://example.com/image.png"]);
  assert.deepEqual(data(await call(client, "apimaster_get_image", { requestKey: imageArgs.requestKey })), image);
  const video = data(await call(client, "apimaster_create_video", videoArgs));
  assert.equal(video.taskId, "example-task");
  assert.deepEqual(data(await call(client, "apimaster_get_video", { taskId: video.taskId })), {
    taskId: "example-task",
    status: "completed",
    contentUrl: "https://apimaster.ai/v1/videos/example-task/content",
  });
  assert.deepEqual(calls.map(call => call.method), ["POST", "GET", "POST", "GET"]);
});

test("a failed submission does not retry or expose transport details", async t => {
  const { client, calls } = await setup(t, {
    allowGeneration: true,
    respond: () => { throw new Error("Untrusted transport diagnostic " + fakeKey); },
  });
  const reply = await call(client, "apimaster_generate_image", imageArgs);
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, /outcome unknown/i);
  assert.doesNotMatch(reply.content[0].text, /fixture-only|Untrusted transport diagnostic/);
  assert.equal(calls.length, 1);
});

test("invalid task IDs and unrecognized media locations are excluded", async t => {
  const { client, calls } = await setup(t, {
    respond: () => Response.json({ data: [{ url: "http://example.com/image.png" }, { url: "https://example.com/image.png" }] }),
  });
  assert.equal((await call(client, "apimaster_get_video", { taskId: "invalid task" })).isError, true);
  assert.equal(calls.length, 0);
  const reply = data(await call(client, "apimaster_get_image", { requestKey: imageArgs.requestKey }));
  assert.deepEqual(reply.imageUrls, ["https://example.com/image.png"]);
  assert.equal(calls.length, 1);
});

test("entry point exits cleanly without a configured key", () => {
  const { status, stderr, stdout } = spawnSync(process.execPath, ["bin/apimaster-mcp.mjs"], {
    env: { APIMASTER_API_KEY: "" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(status, 1);
  assert.match(stderr, /Set APIMASTER_API_KEY/);
  assert.equal(stdout, "");
});

test("the published entry point completes the MCP handshake over stdio", async t => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["bin/apimaster-mcp.mjs"],
    env: { APIMASTER_API_KEY: fakeKey, APIMASTER_ENABLE_GENERATION: "0" },
  });
  const client = new Client({ name: "stdio-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.ok(tools.some(tool => tool.name === "apimaster_list_models"));
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
});

test("async image submission and polling use the original task and sanitize results", async t => {
  const { client, calls } = await setup(t, {
    allowGeneration: true,
    respond: () => calls.length === 1
      ? Response.json({ data: [{ task_id: "fixture-task", status: "submitted" }] }, { status: 202 })
      : Response.json({ data: { task_id: "fixture-task", status: "succeeded", result: { images: [
        { url: ["https://example.com/image.png", "http://example.com/image.png"] },
      ] } } }),
  });
  const image = data(await call(client, "apimaster_generate_image", { ...imageArgs, asynchronous: true }));
  assert.deepEqual(image, { taskId: "fixture-task", status: "submitted" });
  assert.equal(calls[0].url, "https://apimaster.ai/v1/images/generations/async");
  assert.equal(calls[0].headers["Idempotency-Key"], imageArgs.requestKey);
  const completed = data(await call(client, "apimaster_get_image_task", { model: "fixture/namespace", taskId: image.taskId }));
  assert.deepEqual(completed, { taskId: "fixture-task", status: "succeeded", imageUrls: ["https://example.com/image.png"] });
  assert.equal(calls[1].url, "https://apimaster.ai/v1/tasks/fixture-task?model=fixture%2Fnamespace");
  assert.deepEqual(calls.map(call => call.method), ["POST", "GET"]);
});

test("original image receipts only expose validated, customer-facing amounts", async t => {
  const { client, calls } = await setup(t, {
    respond: () => Response.json({ data: {
      status: "accepted", retry_safe: false, task_id: "fixture-task",
      customer_billing: { net_amount: "0.0315", currency: "USD", final: true, extra: fakeKey },
    } }),
  });
  const receipt = data(await call(client, "apimaster_get_image_receipt", { requestKey: imageArgs.requestKey }));
  assert.deepEqual(receipt, { status: "accepted", taskId: "fixture-task", billingFinal: true, netAmount: "0.0315", currency: "USD" });
  assert.equal(calls[0].url, "https://apimaster.ai/v1/image-submissions/by-key");
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].headers["Idempotency-Key"], imageArgs.requestKey);
});

test("the public client stops reading an oversized response", async t => {
  const { client, calls } = await setup(t, {
    respond: () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)),
  });
  const reply = await call(client, "apimaster_get_image", { requestKey: imageArgs.requestKey });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, /oversized/);
  assert.equal(calls.length, 1);
});
