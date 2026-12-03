export function nextId(tasks) {
    return tasks.reduce((max, task) => Math.max(max, task.id), 0) + 1;
}
