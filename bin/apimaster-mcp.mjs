#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../src/server.mjs";

const apiKey = process.env.APIMASTER_API_KEY;
delete process.env.APIMASTER_API_KEY;
if (!apiKey || !/^[\x21-\x7e]{8,512}$/.test(apiKey)) {
  console.error("Set APIMASTER_API_KEY in the local client environment.");
  process.exitCode = 1;
} else {
  try {
    const allowGeneration = process.env.APIMASTER_ENABLE_GENERATION === "1";
    await createServer(apiKey, { allowGeneration }).connect(new StdioServerTransport());
  } catch {
    console.error("APIMaster MCP could not start.");
    process.exitCode = 1;
  }
}
