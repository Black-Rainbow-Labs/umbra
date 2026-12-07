// A small glob matcher for the `paths` matchers of a hook: `*` matches inside one folder, `**`
// matches across folders, `?` matches one character.

/**
 * Turns a glob into a regular expression that matches a whole relative path.
 * @param glob - a pattern such as src/*.txt, or a double star pattern for every folder
 */
export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      const slash = glob[i + 2] === "/";
      out += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (ch === "*") out += "[^/]*";
    else if (ch === "?") out += "[^/]";
    else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/**
 * Returns true when a relative path matches any of the globs.
 * @param relPath - a path relative to the project, with forward slashes
 * @param globs - the glob list
 */
export function matchesAnyGlob(relPath, globs) {
  return globs.some((glob) => globToRegExp(glob).test(relPath));
}
