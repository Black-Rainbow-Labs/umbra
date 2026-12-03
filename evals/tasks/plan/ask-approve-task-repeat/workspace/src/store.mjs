import fs from "node:fs";
import path from "node:path";
import { UsageError } from "./errors.mjs";

/**
 * Returns the home folder given by --home or the TODO_HOME variable.
 * @param options - the parsed options
 */
export function homeDir(options) {
  return options.home || process.env.TODO_HOME || "data";
}

/**
 * Returns today's date as YYYY-MM-DD, or the value of --today so tests can fix it.
 * @param options - the parsed options
 */
export function today(options) {
  return options.today || new Date().toISOString().slice(0, 10);
}

/**
 * Reads tasks.json from the home folder: `{ "nextId": N, "tasks": [...] }`. A missing file is an empty list.
 * @param options - the parsed options
 */
export function readData(options) {
  const file = path.join(homeDir(options), "tasks.json");
  if (!fs.existsSync(file)) return { nextId: 1, tasks: [] };
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * Writes the data back to tasks.json, creating the home folder when needed.
 * @param options - the parsed options
 * @param data - the object returned by readData
 */
export function writeData(options, data) {
  fs.mkdirSync(homeDir(options), { recursive: true });
  fs.writeFileSync(path.join(homeDir(options), "tasks.json"), JSON.stringify(data, null, 2) + "\n");
}

/**
 * Adds an open task to the data and returns it. This is the only place ids are assigned: the next id is taken from
 * `nextId`, which only grows, so an id is never reused.
 * @param data - the object returned by readData
 * @param fields - the title, and optionally the due date, of the new task
 */
export function addTask(data, fields) {
  const task = { id: data.nextId, title: fields.title, due: fields.due || null, status: "open", doneOn: null, tags: [] };
  data.nextId += 1;
  data.tasks.push(task);
  return task;
}

/**
 * Finds the task with the id written on the command line, or throws a UsageError when there is none.
 * @param data - the object returned by readData
 * @param text - the id as typed
 */
export function findTask(data, text) {
  const task = data.tasks.find((candidate) => String(candidate.id) === String(text));
  if (!task) throw new UsageError(`no task ${text}`);
  return task;
}
