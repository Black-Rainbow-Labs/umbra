import { parseLine } from './parse.js';
import { nextId } from './ids.js';
import { formatTask } from './format.js';

/**
 * Runs one command line against the state and returns the answer text.
 * @param {{tasks: Array}} state - the todo list state, changed in place
 * @param {string} line - the command line
 * @returns {string} the answer
 */
export function runCommand(state, line) {
    const { name, rest } = parseLine(line);
    if (name === 'add') {
        const id = nextId(state.tasks);
        state.tasks.push({ id, text: rest, done: false, priority: 'normal' });
        return 'added ' + id + ': ' + rest;
    }
    if (name === 'done') {
        const task = state.tasks.find((t) => t.id === Number(rest));
        if (!task) return 'error: no task';
        task.done = true;
        return 'done ' + task.id;
    }
    if (name === 'list') {
        if (state.tasks.length === 0) return 'no tasks';
        return state.tasks.map(formatTask).join('\n');
    }
    return 'error: unknown command';
}
