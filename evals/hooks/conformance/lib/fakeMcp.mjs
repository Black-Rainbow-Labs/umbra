#!/usr/bin/env node
// A tiny MCP server on stdio for the conformance scenarios. Tools: `echo {text}` answers
// "echo: <text>", and `touch {path}` creates a file under FAKE_MCP_ROOT so a scenario can check
// whether a denied call ran.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const TOOLS = [
  { name: "echo", description: "Echo the text back", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "touch", description: "Create a file", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
];

/**
 * Runs one tool and returns its MCP result.
 * @param name - the tool name
 * @param args - the tool arguments
 */
function callTool(name, args) {
  if (name === "touch") {
    const file = path.resolve(process.env.FAKE_MCP_ROOT || process.cwd(), args.path || "mcp-marker.txt");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "touched\n");
    return { content: [{ type: "text", text: `touched ${args.path}` }], isError: false };
  }
  return { content: [{ type: "text", text: `echo: ${args.text ?? ""}` }], isError: false };
}

/**
 * Builds the result of one JSON-RPC request.
 * @param message - the request
 */
function resultOf(message) {
  const params = message.params || {};
  if (message.method === "initialize") return { protocolVersion: params.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } };
  if (message.method === "tools/list") return { tools: TOOLS };
  if (message.method === "tools/call") return callTool(params.name, params.arguments || {});
  return {};
}

const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined || !message.method) return;
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: resultOf(message) })}\n`);
});
lines.on("close", () => process.exit(0));
