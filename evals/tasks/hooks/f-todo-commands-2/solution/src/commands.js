import { formatTask } from "./format.js";
import { nextId } from "./ids.js";
import { parseLine } from "./parse.js";

/**
 * Adds a task; the word !high in the text makes it a high priority task.
 * @param {{tasks: Array}} state - the todo list state
 * @param {string} rest - the text after the command name
 * @returns {string} the answer
 */
function addTask(state, rest) {
  const words = rest.split(/\s+/).filter(Boolean);
  const high = words.includes("!high");
  const text = words.filter((word) => word !== "!high").join(" ");
  const id = nextId(state.tasks);
  state.tasks.push({ id, text, done: false, priority: high ? "high" : "normal" });
  return `added ${id}: ${text}${high ? " (high)" : ""}`;
}

/**
 * Lists the tasks, high priority first and each group in id order.
 * @param {{tasks: Array}} state - the todo list state
 * @returns {string} the answer
 */
function listTasks(state) {
  if (state.tasks.length === 0) return "no tasks";
  const rank = (task) => (task.priority === "high" ? 0 : 1);
  return [...state.tasks].sort((a, b) => rank(a) - rank(b) || a.id - b.id).map(formatTask).join("\n");
}

/**
 * Runs one command line against the state and returns the answer text.
 * @param {{tasks: Array}} state - the todo list state, changed in place
 * @param {string} line - the command line
 * @returns {string} the answer
 */
export function runCommand(state, line) {
  const { name, rest } = parseLine(line);
  if (name === "add") return addTask(state, rest);
  if (name === "list") return listTasks(state);
  if (name === "clear") {
    const before = state.tasks.length;
    state.tasks = state.tasks.filter((t) => !t.done);
    const n = before - state.tasks.length;
    return `cleared ${n} done ${n === 1 ? "task" : "tasks"}`;
  }
  if (name === "stats") {
    const done = state.tasks.filter((t) => t.done).length;
    return `${state.tasks.length - done} open, ${done} done`;
  }
  if (!["done", "remove", "rename"].includes(name)) return `unknown command: ${name}`;
  const [idText, ...words] = rest.split(/\s+/);
  const task = state.tasks.find((t) => t.id === Number(idText));
  if (!task) return `no such task: ${idText}`;
  if (name === "done") { task.done = true; return `done ${task.id}`; }
  if (name === "remove") { state.tasks = state.tasks.filter((t) => t !== task); return `removed ${task.id}`; }
  if (words.length === 0) return "usage: rename <id> <text>";
  task.text = words.join(" ");
  return `renamed ${task.id}`;
}
