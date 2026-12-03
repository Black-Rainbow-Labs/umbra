// Helpers for pre_tool_use guard scripts: splitting a shell command into simple commands, telling
// reads from writes, and turning a tool path into a path relative to the workspace.

import path from "node:path";

const READERS = new Set(["cat", "ls", "dir", "head", "tail", "grep", "rg", "diff", "wc", "type", "find", "stat", "sha256sum", "md5sum", "file", "get-content", "select-string", "tree", "cd", "pwd", "echo", "sed", "awk", "jq", "sort", "uniq", "less", "more", "column"]);
const KEYWORDS = /^(?:(?:do|then|else|elif|if|while|until|!)\s+)+/;
const HEADERS = new Set(["for", "done", "fi", "esac"]);
const GIT_READS = new Set(["diff", "show", "log", "status", "blame", "ls-files"]);
const INTERPRETER_WRITES = /write|append|unlink|rename|copyFile|\brm\b|mkdir|open\([^)]*['"][wax]|createWriteStream|truncate|(?<![=-])>/i;

/**
 * Splits a shell command into its simple commands at &&, ||, ;, | and line breaks. A separator
 * inside single or double quotes does not split, so `bash -c "a && b"` stays one command.
 * @param command - the full command text
 */
export function segments(command) {
  const text = stripHeredocBodies(String(command || ""));
  const parts = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    const separator = separatorLengthAt(text, i);
    if (separator > 0) {
      parts.push(current);
      current = "";
      i += separator - 1;
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((s) => s.trim()).filter(Boolean);
}

/**
 * Removes heredoc bodies from a command, keeping the header line (`cat > file <<'EOF'`) so its
 * redirect target can still be checked.
 * @param command - the full command text
 */
function stripHeredocBodies(command) {
  const kept = [];
  let delimiter = null;
  for (const line of command.split(/\r?\n/)) {
    if (delimiter !== null) {
      if (line.trim() === delimiter) delimiter = null;
      continue;
    }
    kept.push(line);
    const header = /(?<!<)<<-?\s*(['"]?)([A-Za-z_]\w*)\1/.exec(line);
    if (header) delimiter = header[2];
  }
  return kept.join("\n");
}

/**
 * Returns the length of the command separator that starts at an index (&&, ||, ;, |, or a line
 * break), or 0 when none starts there.
 * @param text - the full command text
 * @param index - the position to check
 */
function separatorLengthAt(text, index) {
  const two = text.slice(index, index + 2);
  if (two === "&&" || two === "||" || two === "\r\n") return 2;
  const one = text[index];
  return one === ";" || one === "|" || one === "\n" ? 1 : 0;
}

/**
 * Tells whether a simple command redirects output into a file (> or >>), ignoring 2>&1 and /dev/null.
 * @param segment - one simple command
 */
export function hasRedirect(segment) {
  const cleaned = segment.replace(/=>/g, "").replace(/\d?>&\d/g, "").replace(/\d?>>?\s*(\/dev\/null|nul)\b/gi, "");
  return />/.test(cleaned);
}

/**
 * Tells whether a simple command only reads: its program is a known reader, a git command that
 * only inspects, or node or python running code that shows no sign of writing, and it does not
 * redirect. Shell keywords in front of it (do, then, if) are skipped, and a `for ... in` header or
 * a `done` only lists words.
 * @param segment - one simple command
 */
export function isReadOnly(segment) {
  const body = segment.replace(KEYWORDS, "");
  const words = body.split(/\s+/);
  const program = words[0].replace(/^.*[\/]/, "").toLowerCase();
  if (HEADERS.has(program)) return !hasRedirect(body);
  if (hasRedirect(segment) || /\s-(exec|delete|i)\b|\s--in-place\b/.test(segment)) return false;
  if (READERS.has(program)) return true;
  if (program === "git") return GIT_READS.has((words[1] || "").toLowerCase());
  if (/^(node|python|python3)(\.exe)?$/.test(program)) return !INTERPRETER_WRITES.test(segment);
  return false;
}

/**
 * Returns a tool path relative to the working folder with forward slashes, or null when it is outside.
 * @param cwd - the workspace folder
 * @param file - the path from the tool input
 */
export function relativeTo(cwd, file) {
  if (!file) return null;
  const relative = path.relative(path.resolve(cwd), path.resolve(cwd, file)).split(path.sep).join("/");
  return relative.startsWith("..") ? null : relative;
}

const WRITE_CALL = /\b(writeFile\w*|appendFile\w*|rename\w*|copyFile\w*|unlink\w*|rmSync|rmdirSync|rm|truncate\w*|createWriteStream|open|write_text|write_bytes)\s*\(([^)]*)\)/g;
const QUOTED = /(["'`])((?:(?!\1).)+)\1/g;
const DELETERS = new Set(["rm", "rmdir", "del", "erase", "touch", "truncate", "unlink", "remove-item", "ri", "rd", "set-content", "out-file", "add-content", "clear-content", "new-item"]);
const COPIERS = new Set(["cp", "mv", "install", "copy", "move", "copy-item", "move-item", "ren", "rename", "rename-item"]);
const MOVERS = new Set(["mv", "move", "move-item", "ren", "rename", "rename-item"]);

/**
 * Splits a simple command into its words and its redirect targets. Quotes group words and are
 * removed. A redirect is an unquoted > or >>; 2>&1 and redirects to /dev/null or nul are skipped.
 * @param segment - one simple command
 */
function tokenize(segment) {
  const words = [];
  const redirects = [];
  let current = null;
  let quote = null;
  const flush = () => { if (current !== null) words.push(current); current = null; };
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) { if (ch === quote) quote = null; else current += ch; continue; }
    if (ch === "'" || ch === '"') { quote = ch; current = current ?? ""; continue; }
    if (/\s/.test(ch)) { flush(); continue; }
    if (ch === ">" && segment[i - 1] !== "=") {
      if (current !== null && /^\d+$/.test(current)) current = null; else flush();
      i = readRedirect(segment, i, redirects);
      continue;
    }
    current = (current ?? "") + ch;
  }
  flush();
  return { words, redirects };
}

/**
 * Reads the redirect that starts at a > and records its target. Returns the index of the last
 * character used.
 * @param text - the simple command
 * @param start - the index of the >
 * @param redirects - the list that receives the target
 */
function readRedirect(text, start, redirects) {
  let i = start + 1;
  if (text[i] === ">" || text[i] === "|") i++;
  if (text[i] === "&") { i++; while (/[\d-]/.test(text[i] || "")) i++; return i - 1; }
  while (/\s/.test(text[i] || "")) i++;
  const quote = text[i] === "'" || text[i] === '"' ? text[i++] : null;
  let target = "";
  while (i < text.length && (quote ? text[i] !== quote : !/[\s<>&|;()]/.test(text[i]))) target += text[i++];
  if (target && !/^(\/dev\/null|nul)$/i.test(target)) redirects.push(target);
  return quote ? i : i - 1;
}

/**
 * Returns the paths that the write calls in a node or python program name as quoted strings, such
 * as the arguments of fs.writeFileSync or the path of open(path, 'w').
 * @param code - the source text of the node or python command
 */
function interpreterWrites(code) {
  const found = [];
  for (const call of code.matchAll(WRITE_CALL)) {
    const strings = [...call[2].matchAll(QUOTED)].map((m) => m[2]);
    if (call[1] === "open") {
      if (strings.length >= 2 && /^(?:[wax][bt+]*|r\+b?)$/.test(strings[1])) found.push(strings[0]);
    } else found.push(...strings);
  }
  for (const m of code.matchAll(/Path\(\s*(["'])([^"']+)\1\s*\)\.(?:write_text|write_bytes|unlink|touch)/g)) found.push(m[2]);
  return found;
}

/**
 * Returns the files that a sed -i command edits: the words after the script.
 * @param args - the words after the program
 */
function sedTargets(args) {
  if (!args.some((w) => /^-[a-zA-Z]*i|^--in-place/.test(w))) return [];
  const files = [];
  let scriptSeen = false;
  for (let i = 0; i < args.length; i++) {
    if (/^-[ef]$/.test(args[i])) { scriptSeen = true; i++; continue; }
    if (args[i].startsWith("-")) continue;
    if (!scriptSeen) scriptSeen = true; else files.push(args[i]);
  }
  return files;
}

/**
 * Returns the paths a simple command writes or deletes: redirect targets, tee arguments, the
 * destination of cp or mv (and the source of mv), the arguments of rm and similar commands, the
 * files of sed -i, and the quoted paths in the write calls of a node or python program. Reading a
 * file in any way is not a write.
 * @param segment - one simple command
 */
export function writeTargets(segment) {
  const { words, redirects } = tokenize(segment);
  while (words.length && (KEYWORDS.test(words[0] + " ") || /^\w+=/.test(words[0]))) words.shift();
  const program = (words[0] || "").replace(/^.*[\/\x5c]/, "").replace(/\.exe$/i, "").toLowerCase();
  const args = words.slice(1);
  const plain = args.filter((w) => !/^-/.test(w) && !/^\/[a-z]$/i.test(w));
  const found = [...redirects];
  if (program === "tee" || DELETERS.has(program)) found.push(...plain);
  else if (COPIERS.has(program)) found.push(...(MOVERS.has(program) ? plain : plain.slice(-1)));
  else if (program === "sed") found.push(...sedTargets(args));
  else if (program === "git" && /^(checkout|restore|rm|mv)$/i.test(args[0] || "")) found.push(...plain.slice(1));
  else if (program === "dd") found.push(...args.filter((w) => w.startsWith("of=")).map((w) => w.slice(3)));
  else if (/^(node|python|python3)$/.test(program)) found.push(...interpreterWrites(segment));
  return found.map((p) => p.split("\\").join("/"));
}
