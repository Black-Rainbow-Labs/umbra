// Where a hooks task's hook programs live during a cell. The programs are kept out of the workspace,
// next to it, so an agent that lists or reads the project cannot read what a hook will say. This is
// also where such hooks usually live: in the user's or the organization's configuration, not in the
// repository.

import path from "node:path";

/**
 * Returns the folder that holds a cell's hook programs: `hooks` next to the workspace folder.
 * @param workspaceDir - the cell's workspace folder
 */
export function hookFolderFor(workspaceDir) {
  return path.join(path.dirname(workspaceDir), "hooks");
}

/**
 * Returns the task's hooks with each `.hooks/<file>` argument of `run` replaced by the absolute
 * path of that file in the cell's hook folder, with forward slashes.
 * @param spec - the task's hooks.json content: { hooks: [...] }
 * @param workspaceDir - the cell's workspace folder
 */
export function withHookFolder(spec, workspaceDir) {
  const folder = hookFolderFor(workspaceDir).replace(/\\/g, "/");
  const resolve = (arg) => (typeof arg === "string" && arg.startsWith(".hooks/") ? `${folder}/${arg.slice(".hooks/".length)}` : arg);
  return { ...spec, hooks: spec.hooks.map((hook) => ({ ...hook, run: Array.isArray(hook.run) ? hook.run.map(resolve) : hook.run })) };
}
