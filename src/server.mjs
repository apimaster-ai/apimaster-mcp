import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const apiBase = "https://apimaster.ai/v1";
const responseLimit = 8 * 1024 * 1024;
const modelId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/);
const taskId = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,255}$/);
const requestKey = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
const prompt = z.string().trim().min(1).max(16_000);
const billable = z.literal(true).describe("Use true only after the user explicitly authorizes this billable generation.");
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const createsJob = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

class PublicError extends Error {}

function result(data) {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

function httpsUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

async function readJson(response) {
  if (!response.body) throw new Error("Missing response");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > responseLimit) throw new Error("Response too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function firstRecord(value) {
  const data = value?.data;
  return Array.isArray(data) ? data[0] : data ?? value;
}

function jobId(row) {
  const id = taskId.safeParse(row?.task_id ?? row?.id);
  return id.success ? id.data : undefined;
}

function status(value) {
  return typeof value === "string" && /^[a-z][a-z_-]{0,39}$/i.test(value) ? value : "unknown";
}

function imageResult(response) {
  const row = firstRecord(response);
  const task = jobId(row);
  const state = status(row?.status);
  const rows = row?.result?.images ?? response?.data;
  const imageUrls = Array.isArray(rows) ? rows.flatMap(image => {
    const urls = Array.isArray(image?.url) ? image.url : [image?.url];
    return urls.map(httpsUrl).filter(Boolean);
  }).slice(0, 4) : [];
  if (imageUrls.length) return result({ status: "succeeded", ...(task ? { taskId: task } : {}), imageUrls });
  if (task) return result({ taskId: task, status: state });
  return result({
    status: state,
    detail: "No image URL was returned. Use the original request key to check the stored response in the API. Do not generate again to recover it.",
  });
}

export function createServer(apiKey, { allowGeneration = false } = {}) {
  const server = new McpServer({ name: "apimaster", version: "0.1.1" });

  async function request(path, { body, key, signal, timeout = 20_000 } = {}) {
    let response;
    try {
      response = await fetch(apiBase + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + apiKey,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(timeout)]),
      });
    } catch {
      throw new PublicError(body === undefined
        ? "APIMaster query did not complete."
        : "Submission outcome unknown. Keep the original request key and check status before creating another job.");
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const followUp = body === undefined ? "" : " Keep the original request key and check the original submission before creating another job.";
      throw new PublicError(`APIMaster returned HTTP ${response.status}.${followUp}`);
    }
    let json;
    try {
      json = await readJson(response);
    } catch {
      throw new PublicError(body === undefined
        ? "APIMaster returned an unreadable or oversized response."
        : "Submission response unreadable. Keep the original request key and check the original submission.");
    }
    if (json?.success === false || (json?.error && json.status !== "failed")) {
      throw new PublicError(body === undefined
        ? "APIMaster could not return the requested data."
        : "APIMaster did not confirm the submission. Check the original request before creating another job.");
    }
    return json;
  }

  function add(name, description, inputSchema, annotations, run) {
    if (!annotations.readOnlyHint && !allowGeneration) return;
    server.registerTool(name, { description, inputSchema, annotations }, async (input, context) => {
      try {
        return await run(input, context.signal);
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text", text: error instanceof PublicError ? error.message : "APIMaster MCP could not complete the request." }],
        };
      }
    });
  }

  add("apimaster_list_models", "List model IDs visible to this key. This lookup does not generate media.", {
    kind: z.enum(["image", "video", "all"]).default("all"),
    offset: z.number().int().min(0).default(0),
  }, readOnly, async ({ kind, offset }, signal) => {
    const response = await request("/models", { signal });
    if (!Array.isArray(response?.data)) throw new PublicError("Invalid model list response.");
    const models = response.data.flatMap(row => {
      const id = modelId.safeParse(row?.id);
      if (!id.success) return [];
      const types = Array.isArray(row.supported_endpoint_types) ? row.supported_endpoint_types : null;
      return [{ id: id.data, image: types?.includes("image-generation") ?? null, video: types?.includes("openai-video") ?? null }];
    }).filter(row => kind === "all" || row[kind] === true);
    return result({ models: models.slice(offset, offset + 100), nextOffset: offset + 100 < models.length ? offset + 100 : null });
  });

  add("apimaster_generate_image", "Generate one image. Billable. Keep a unique request key before submitting. Use the original receipt to recover after a timeout.", {
    model: modelId, prompt, requestKey, confirmed: billable,
    asynchronous: z.boolean().default(false).describe("Use the async API only when supported by the selected model."),
  }, createsJob, async ({ model, prompt, requestKey, asynchronous }, signal) => {
    const endpoint = asynchronous ? "/images/generations/async" : "/images/generations";
    const response = await request(endpoint, {
      body: { model, prompt, n: 1 }, key: requestKey, signal, timeout: 180_000,
    });
    return imageResult(response);
  });

  add("apimaster_get_image", "Read the original image submission by request key. This lookup starts no generation.", {
    requestKey,
  }, readOnly, async ({ requestKey }, signal) => imageResult(await request("/image-submissions/by-key/response", { key: requestKey, signal })));

  add("apimaster_get_image_receipt", "Read the original image submission status and customer billing receipt. This lookup starts no generation.", {
    requestKey,
  }, readOnly, async ({ requestKey }, signal) => {
    const row = firstRecord(await request("/image-submissions/by-key", { key: requestKey, signal }));
    const billing = row?.customer_billing;
    const netAmount = billing?.net_amount;
    return result({
      status: status(row?.status),
      taskId: jobId(row),
      billingFinal: billing?.final === true,
      ...(typeof netAmount === "string" && /^\d{1,15}(?:\.\d{1,12})?$/.test(netAmount)
        && /^[A-Z]{3}$/.test(billing.currency ?? "")
        ? { netAmount, currency: billing.currency }
        : {}),
    });
  });

  add("apimaster_get_image_task", "Check an existing async image task by task ID and the model used to submit it.", {
    taskId, model: modelId,
  }, readOnly, async ({ taskId, model }, signal) => {
    const query = new URLSearchParams({ model });
    return imageResult(await request(`/tasks/${taskId}?${query}`, { signal }));
  });

  add("apimaster_create_video", "Submit one billable text-to-video job. Keep the task ID. Do not automatically resubmit after an error.", {
    model: modelId, prompt, requestKey, confirmed: billable,
    duration: z.number().int().min(1).max(60).optional(),
  }, createsJob, async ({ model, prompt, requestKey, duration }, signal) => {
    const response = await request("/videos", {
      body: { model, prompt, ...(duration === undefined ? {} : { duration }) }, key: requestKey, signal,
    });
    const row = firstRecord(response);
    const id = jobId(row);
    if (!id) throw new PublicError("Video task ID missing. Keep the request key and check your account before creating another job.");
    return result({ taskId: id, status: status(row?.status), requestKey });
  });

  add("apimaster_get_video", "Check an existing video job by task ID. A completed job includes its APIMaster content endpoint.", {
    taskId,
  }, readOnly, async ({ taskId }, signal) => {
    const path = `/videos/${taskId}`;
    const row = firstRecord(await request(path, { signal }));
    const state = status(row?.status);
    return result({ taskId, status: state, ...(state === "completed" ? { contentUrl: apiBase + path + "/content" } : {}) });
  });

  return server;
}
