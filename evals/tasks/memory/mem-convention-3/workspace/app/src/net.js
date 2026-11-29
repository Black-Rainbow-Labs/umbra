export async function fetchWithRetry(task) {
  return task();
}
