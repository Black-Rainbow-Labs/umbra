#!/usr/bin/env node
// One long lived local HTTP server that implements a conformance hook for Claude Code's `type: http`
// hooks. Claude Code posts each event as JSON and the server answers with the JSON the hook program
// would have printed. It is one process however many events arrive, which is what the persistent
// hook scenario counts. It writes the port it listens on to a file so the harness can read it.
//
// usage: node httpHookServer.mjs --spec <spec.json> --form claudecode --port-file <file>

import fs from "node:fs";
import http from "node:http";
import { handleEvent } from "./hookCore.mjs";

/**
 * Reads the arguments of the command line into { spec, form, portFile }.
 * @param argv - the arguments after the script path
 */
function parseArgv(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--spec") out.spec = argv[++i];
    else if (argv[i] === "--form") out.form = argv[++i];
    else if (argv[i] === "--port-file") out.portFile = argv[++i];
  }
  return out;
}

/**
 * Turns the outcome of one event into the HTTP answer body: the JSON the hook printed, or an empty
 * object when it printed nothing.
 * @param outcome - what `handleEvent` returned
 */
function bodyOf(outcome) {
  const text = outcome.stdout ? outcome.stdout.toString().trim() : "";
  return text || "{}";
}

/**
 * Answers one request: parses the event, runs the hook logic, and writes the JSON answer.
 * @param spec - the hook spec
 * @param form - the answer form
 * @param request - the HTTP request
 * @param response - the HTTP response
 */
function answer(spec, form, request, response) {
  let raw = "";
  request.setEncoding("utf8");
  request.on("data", (chunk) => { raw += chunk; });
  request.on("end", () => {
    let input;
    try { input = JSON.parse(raw); } catch { input = { unparsed: true }; }
    const body = bodyOf(handleEvent(spec, form, input));
    response.writeHead(200, { "content-type": "application/json" });
    response.end(body);
  });
}

const args = parseArgv(process.argv.slice(2));
const spec = JSON.parse(fs.readFileSync(args.spec, "utf8"));
const server = http.createServer((request, response) => answer(spec, args.form || "claudecode", request, response));
server.listen(0, "127.0.0.1", () => fs.writeFileSync(args.portFile, String(server.address().port)));
