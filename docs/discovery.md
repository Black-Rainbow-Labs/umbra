# Where files are found

Umbra reads the instruction files, skills, command files and MCP server files that other coding agents
use. This page lists every place it looks, in order, and the rules it follows when two places hold the
same thing. It also shows how to turn each source off and how to check what Umbra found.

## What Umbra found, for one project

Four commands list what Umbra found for a folder. This run is in `/home/you/dev/shop/src/checkout`. The
project has a `.git` folder at `/home/you/dev/shop`, a `CLAUDE.md` and an `AGENTS.md`, a Cursor rule, a
Claude Code skill, a command file and an MCP file. The home folder has a personal `UMBRA.md`, a
`CLAUDE.md`, a skill and a Cursor MCP file.

```text
$ umbra instructions
5 instruction files, 386 bytes

umbra      User       55 bytes  /home/you/.umbra/UMBRA.md
claude     User       36 bytes  /home/you/.claude/CLAUDE.md
cursor     Project       23 bytes  /home/you/dev/shop/.cursor/rules/style.mdc
agents     Project       45 bytes  /home/you/dev/shop/AGENTS.md
claude     Project      227 bytes  /home/you/dev/shop/CLAUDE.md

$ umbra skills
2 skills

release-notes                claude         Project
    Write release notes from the git log. Use when asked for release notes or a changelog. The person names a vers...
    /home/you/dev/shop/.claude/skills/release-notes/SKILL.md
commit-message               claude         User
    Write a commit message in the style of this person. Use before every git commit.
    /home/you/.claude/skills/commit-message/SKILL.md

$ umbra commands
1 commands

/review                      claude     /home/you/dev/shop/.claude/commands/review.md

$ umbra mcp
2 MCP servers (first one found wins for each name). `umbra mcp enable <name>` and `umbra mcp disable <name>` change which start.

tickets              on   claude          Project /home/you/dev/shop/.mcp.json
    stdio: node /home/you/dev/shop/tools/tickets-server.js (0 env vars)
wiki                 on   cursor          User /home/you/.cursor/mcp.json
    http: https://wiki.example.com/mcp (1 headers)
```

Each line shows the tool whose file it is (`claude`, `cursor`, `agents`, `umbra`), whether the file
is in your home folder (`User`) or in the project (`Project`), and the full path. The instruction
files are listed in the order they go into the prompt. `umbra instructions` counts 227 bytes for the
project `CLAUDE.md` because the file it imports, `docs/style.md`, is added to it.

All four commands take `--cwd <folder>` to look from another folder, `--json` to print JSON, and the
options in [Turning a source off](#turning-a-source-off). [Command line](command-line.md) lists them.

## Terms used on this page

| Term | Meaning |
|---|---|
| Home | Your home folder, written `~`. |
| Working folder | The folder Umbra runs in. `--cwd` sets it. The default is the current folder. |
| Project root | The nearest folder at or above the working folder that holds `.git`. With no `.git` anywhere above, the working folder itself. |
| Source | One tool's set of files, such as `claude` for Claude Code. A source is named in `--no-source` and in the `[sources]` table. |
| Frontmatter | The block between two `---` lines at the top of a Markdown file. It holds `key: value` lines. |
| Import | A line in an instruction file such as `@docs/style.md`. Umbra adds the named file to the prompt. |

## What Umbra reads

| Kind of file | What it is for | Where the search order is | The page that explains it |
|---|---|---|---|
| Instruction files | Rules the model follows in every task | [Instruction files](#instruction-files) | This page |
| Skills | Folders of instructions the model reads when a task matches | [Where skills are searched](#where-skills-are-searched) | [Skills](skills.md) |
| Command files | Prompts you start with `/name` | [Where command files are searched](#where-command-files-are-searched) | [Slash commands](slash-commands.md) |
| MCP server files | Programs that give the model more tools | [MCP](mcp.md) | [MCP](mcp.md) |
| Hooks | Commands Umbra runs at fixed points of a session | [Hooks](hooks.md) | [Hooks](hooks.md) |

Hooks are the one kind Umbra reads only from its own files. A hook runs a command on your machine,
so Umbra does not take hooks from another tool's files. [Hooks](hooks.md) lists where they are
defined and how a project's hooks are approved.

## Turning a source off

Each tool's files can be turned off by name. These are the names:

| Name | What it turns off |
|---|---|
| `umbra` | `UMBRA.md`, and the `.umbra` folders for skills, commands and MCP files, in the project and in `~/.umbra`. It does not turn off `config.toml`. |
| `claude` | `CLAUDE.md` files, Claude Code rule folders, skills (including installed plugins), commands, `.mcp.json` and `~/.claude.json` |
| `codex` | The Codex `AGENTS.md` files, skills, prompts and `config.toml` |
| `gemini` | `GEMINI.md` files, skills, commands and `settings.json` |
| `opencode` | opencode's global `AGENTS.md`, skills, commands and `opencode.json` |
| `cursor` | `.cursorrules`, `.cursor/rules` and `mcp.json` |
| `copilot` | `.github/copilot-instructions.md`, `.github/instructions`, `.github/skills` and `.github/prompts` |
| `windsurf` | Windsurf and Devin rules, global rules and skills |
| `cline` | Cline rule files and folders |
| `agents` | `~/.agents/AGENTS.md`, `.agents/skills` and `~/.agents/skills` |
| `vscode` | `.vscode/mcp.json` |
| `claude_desktop` | Claude Desktop's `claude_desktop_config.json` |

`AGENTS.md` files inside the project are read when any of `agents`, `codex`, `opencode`, `cursor`,
`copilot`, `windsurf` or `cline` is on. `--no-source agents` alone does not stop them.

Turn a source off for one run with `--no-source`, or for every run in the `[sources]` table of a
config file:

```bash
umbra --no-source claude,cursor "add a test for the cart"
umbra skills --no-source claude
```

```toml
[sources]
claude = false
cursor = false
```

`--no-source` accepts a comma separated list and can be repeated. A name that is not in the table
stops the command with `umbra: unknown source 'nonsense'`.

Each kind of file also has its own switch:

| To turn off | For one run | In a config file |
|---|---|---|
| All instruction files | `--no-instructions` | `instructions.enabled = false` |
| All skills | `--no-skills` | `skills.enabled = false` |
| All command files | no option | `commands.enabled = false` |
| All MCP servers | `--no-mcp` | `mcp.enabled = false` |
| All hooks | `--no-hooks` | `hooks.enabled = false` |
| One skill by name | no option | `skills.disabled = ["release-notes"]` |

`--mcp a,b` starts only the MCP servers named `a` and `b`. `skills.extra_paths` adds folders to the
skill search, and `instructions.extra_files` adds files to the instruction files. Both are described
below. [Configuration](configuration.md) lists every setting.

## Instruction files

An instruction file is a Markdown file of rules for the model, such as `CLAUDE.md` or `AGENTS.md`.
Umbra reads the instruction files of every tool in the table below and adds them to the system prompt
from the most general to the most specific. A project's file comes after your personal one, so it wins
when the two disagree.

```mermaid
flowchart TD
    A[1. User files in your home folder] --> B[2. Rule folders at the project root] --> C[3. Files in each folder from the project root<br/>down to the working folder]
    C --> D[4. instructions.extra_files]
```

### 1. User files

| Tool | File |
|---|---|
| Umbra | `~/.umbra/UMBRA.md` |
| Claude Code | `~/.claude/CLAUDE.md`, `~/.claude/rules/` |
| Codex | `~/.codex/AGENTS.override.md` when it has content, otherwise `~/.codex/AGENTS.md`. `CODEX_HOME` moves the folder. |
| Gemini CLI | `~/.gemini/GEMINI.md` |
| opencode | `~/.config/opencode/AGENTS.md` |
| Shared | `~/.agents/AGENTS.md` |
| Windsurf | `~/.devin/global_rules.md`, `~/.codeium/windsurf/memories/global_rules.md` |
| Cline | `~/Documents/Cline/Rules/`, `~/.cline/rules/` |

### 2. Rule folders at the project root

| Tool | Files |
|---|---|
| Claude Code | `.claude/rules/` |
| Cursor | `.cursorrules`, `.cursor/rules/` |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/instructions/` |
| Windsurf | `.windsurfrules`, `.windsurf/rules/`, `.devin/rules/` |
| Cline | `.clinerules` (a file or a folder), `.cline/rules/` |

A rule folder is read for `.md`, `.mdc` and `.txt` files, in name order, down to four levels of
subfolders.

### 3. Each folder from the project root down to the working folder

Umbra reads these files in the project root, then in each folder below it, down to the working folder.

| File | Read by |
|---|---|
| `AGENTS.override.md` when it has content, otherwise `AGENTS.md` | Codex, opencode, Cursor, Copilot, Windsurf, Cline |
| `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` | Claude Code |
| `GEMINI.md` | Gemini CLI |
| `UMBRA.md` | Umbra |

### 4. Files you name in the config

`instructions.extra_files` is a list of files that always load, after the folder files. A path can
start with `~/`. An extra file follows `@path` imports like `UMBRA.md` does.

```toml
[instructions]
extra_files = ["~/notes/team-rules.md"]
```

### Rules for instruction files

- **Each file loads once**, even when two paths lead to it.
- **Two files with the same content load once.** A machine that keeps `~/.codex/AGENTS.md` as a hard
  link or a copy of `~/.claude/CLAUDE.md` gets one copy in the prompt. The copy that comes first in
  the order above is the one kept.
- **Empty files are skipped.**
- **`@path` imports** are followed in `UMBRA.md`, `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md`, Claude
  Code rule files and `instructions.extra_files`. `AGENTS.md` files and the Cursor, Copilot, Windsurf
  and Cline rule files do not follow imports.
  - A path is relative to the file that holds it. `~/` means your home folder.
  - Imports are followed up to four levels deep.
  - An import inside a code block or inline code is ignored, and so is an email address.
  - The imported text is added after the file that imports it, under the line
    `<!-- imported from <path> -->`.
  - A file that was imported is not loaded again as a file of its own. Its size counts toward the
    size limit.
- **Rule files with frontmatter** are included only when they apply to every file. A rule file applies
  to every file when it has `alwaysApply: true` (Cursor), `trigger: always_on` (Windsurf), `applyTo`
  set to `"**"` or `"**/*"` (Copilot), or none of the keys `alwaysApply`, `trigger`, `applyTo`,
  `paths` and `globs` (Claude Code and Cline). A rule tied to particular files is left out, because
  Umbra does not track which files the agent is editing. A rule file with no frontmatter is always
  included.
- **The total size is limited** by `instructions.max_bytes`, which is 262,144 bytes (256 KB) by
  default. A file that would take the total over the limit is skipped, and Umbra prints
  `umbra: skipped <path> because the instruction budget of <N> bytes is used up` on stderr. A smaller
  file later in the order can still fit.

### How the instruction files reach the model

Umbra reads the instruction files when a run starts. It writes them into the system prompt in an
`<instructions>` block, one `<instruction_file>` element for each file with its `path`, `source` and
`scope`, and one sentence that says a later file wins when two files disagree. `umbra prompt` prints
the system prompt a task would get, so you can read the block. In an editor, Umbra reads the files
for the folder each session starts in. See [Editors and ACP](acp.md).

## Where skills are searched

A skill is a folder with a `SKILL.md` file. [Skills](skills.md) explains how to write one. Umbra
searches these folders in this order. When two skills have the same name, the first one found is
used, so a project skill overrides your personal one.

| Order | Folders |
|---|---|
| 1 | The folders in `skills.extra_paths` |
| 2 | In each folder from the working folder up to the project root: `.umbra/skills`, `.agents/skills`, `.claude/skills`, `.codex/skills`, `.gemini/skills`, `.opencode/skills`, `.opencode/skill`, `.github/skills`, `.windsurf/skills`, `.devin/skills` |
| 3 | `~/.umbra/skills`, `~/.agents/skills`, `~/.claude/skills` |
| 4 | The `skills` folder of each installed Claude Code plugin, read from `~/.claude/plugins/installed_plugins.json` |
| 5 | `~/.codex/skills`, `~/.gemini/skills`, `~/.config/opencode/skills`, `~/.config/opencode/skill`, `~/.copilot/skills`, `~/.config/devin/skills` |

In row 2, the folder nearest the working folder is searched first. Umbra looks up to three folders
deep under each folder in the table, which finds the claude.ai skills Claude Code keeps under
`~/.claude/skills/synced/<id>/`. Hidden folders and `node_modules` are skipped.

## Where command files are searched

A command file is a Markdown or TOML file that holds a prompt. A task that starts with `/name` is
replaced by the prompt of the command file with that name. [Slash commands](slash-commands.md)
explains how to write one. The first command found with a name is used, so a project command
overrides your personal one.

| Order | Folders |
|---|---|
| Project | `.umbra/commands`, `.claude/commands`, `.gemini/commands`, `.opencode/command`, `.opencode/commands`, `.github/prompts` |
| User | `~/.umbra/commands`, `~/.claude/commands`, `~/.codex/prompts`, `~/.gemini/commands`, `~/.config/opencode/command`, `~/.config/opencode/commands` |

The project folders are read at the project root only. Skills and instruction files also come from
the folders between the project root and the working folder, and command files do not.

## Where MCP server files are searched

[MCP](mcp.md) lists the sixteen places Umbra looks for MCP servers, in order, and the formats of the
files.

## Where hooks are defined

[Hooks](hooks.md) explains where hooks are defined, in which order, and why a hook in a repository
needs your approval before it runs.

## Checking what Umbra found

| Command | What it lists |
|---|---|
| `umbra instructions` | The instruction files, in prompt order, with their sizes |
| `umbra skills` | The skills, with the tool each came from and its path |
| `umbra commands` | The command files |
| `umbra mcp` | The MCP servers, with the file each came from and whether it starts |
| `umbra prompt "<task>"` | The system prompt and first message a task would get |

If a file is missing from the list, check these in order: the file name and folder against the tables
on this page, whether `--no-source` or a `[sources]` entry turned its tool off, and whether the
working folder is below the project root you expect. A folder with no `.git` anywhere above it is its
own project root.
