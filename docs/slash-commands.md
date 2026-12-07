# Slash commands

A line that starts with `/` is a command. Umbra has sixteen commands of its own, such as `/model` and
`/compact`. You can also write a command of your own: a Markdown file that holds a prompt, which
Umbra sends to the model when you type the file's name after a `/`. This page lists the commands
Umbra has and explains how to write your own.

## A first command

This file is saved as `.umbra/commands/fix-issue.md` in a project:

```text
---
description: Fix a numbered issue and run the tests
---
Fix issue $1 in this repository.

1. Read the issue text with `gh issue view $1`.
2. Find the code the issue describes and change it.
3. Run the tests and show the result.

Extra notes from the person: $ARGUMENTS
```

`umbra commands` shows that Umbra found it:

```text
1 commands

/fix-issue                   umbra      /home/you/project/.umbra/commands/fix-issue.md
```

Typing `/fix-issue 42 only on linux` in Umbra sends the model this text. `$1` became `42`, and
`$ARGUMENTS` became everything after the command name:

```text
Fix issue 42 in this repository.

1. Read the issue text with `gh issue view 42`.
2. Find the code the issue describes and change it.
3. Run the tests and show the result.

Extra notes from the person: 42 only on linux
```

The screen shows the line you typed, `/fix-issue 42 only on linux`. The model receives the expanded
text.

## Terms used on this page

| Term | Meaning |
|---|---|
| Built in command | A command Umbra has, such as `/model`. The table below lists all of them |
| Command file | A Markdown or TOML file that holds a prompt. Its name becomes the name of a command |
| Custom command | A command that a command file defines. The command popup calls it `custom` |
| Skill | A folder with a `SKILL.md` file. A skill can also be started with `/<skill name>`. See [Skills](skills.md) |
| Argument text | Everything typed after the command name |
| Command popup | The list of commands above the input line while you type a `/` |

## The commands Umbra has

| Command | What it does |
|---|---|
| `/config` | Opens the configuration modal. See [The configuration modal](terminal.md#the-configuration-modal) |
| `/model [name]` | Opens the model picker, or switches to the named model from the next model call |
| `/mcp` | Opens the MCP panel. See [MCP](mcp.md#the-mcp-panel) |
| `/mode [confirm, yolo, human, refuse]` | Opens the mode picker, or switches to the named mode. See [Modes](modes.md) |
| `/plan <request>` | Plans the request before doing it. See [Plan mode](plan-mode.md) |
| `/plan` | Shows the saved plan. Works while the agent works |
| `/plan approve` | Carries out a plan that is ready, in the same conversation |
| `/plan edit` | Names the plan file. When you change that file, the edited text is the plan that gets approved |
| `/plan cancel` | Leaves plan mode. The next message is done without a plan |
| `/effort [level]` | Opens the effort picker, or sets how much the model thinks. See [Thinking effort](effort.md) |
| `/clear` | Saves this session and starts a new one with an empty history. The old session stays in the resume list |
| `/compact [focus]` | Summarizes the history now, keeping what `focus` names. See [Long sessions and compaction](compaction.md) |
| `/resume [id]` | Opens the session picker, or resumes the session with that id. See [Sessions](sessions.md#sessions) |
| `/skills` | Opens a picker of skills. Enter puts `/<skill> ` in the input line. See [Skills](skills.md#picking-a-skill-with-skills) |
| `/update` | Installs the newest release and restarts into this session |
| `/remember <text>` | Saves a note to the project memory. See [Memory](memory.md) |
| `/forget <text or note id>` | Removes a note from the project memory. See [Memory](memory.md) |
| `/hooks` | Lists this session's hooks with how many times each ran and failed. See [Hooks](hooks.md) |
| `/help` | Prints the commands and the keys |
| `/quit` | Ends the session. `/exit` does the same |

The command popup shows eight rows at a time and scrolls with Up and Down. Names that start with the
typed text come first, then names that contain it. Case does not matter.

### Choices after the command name

After `/effort `, `/model `, `/mode ` and `/resume ` with a space, the popup lists the choices for
the argument instead of commands:

| Command | Choices |
|---|---|
| `/effort ` | `default` and the effort levels the model in use takes, with what each one sends |
| `/model ` | The named models, the `models` list, and the known models of each provider that has a credential and uses the official API address of its kind |
| `/mode ` | `confirm`, `yolo`, `human` and `refuse` |
| `/resume ` | Up to 50 of this folder's saved sessions, newest first, as the id with the age and title. The session on screen is left out |

This is the popup after typing `/mode `. The row for the mode in use is marked `current`:

```text
 › confirm   mode
   yolo      current
   human     mode
   refuse    mode
```

A second word closes the popup. Tab completes the choice and Enter runs it. Enter right after the
space, with nothing typed, runs the command with no argument, which opens its picker.
[The command popup keys](terminal.md#the-command-popup) lists every key.

### While the agent works

A command typed while the agent works does one of three things.

| Command | What happens |
|---|---|
| `/config`, `/mcp`, `/model`, `/mode`, `/effort`, `/skills`, `/help` | Run at once, with or without an argument. A new model, mode or effort level applies from the next model call |
| `/compact`, `/hooks`, `/remember`, `/forget`, `/update` | Sent to the agent. They run at its next safe point, before the next model call. `/update` installs when the turn ends |
| `/quit` | Shows `the session ends after the current step` and ends the session after the current step |
| `/clear`, and `/resume` with or without an id | Refused with the notice `wait for the agent to finish, or press Ctrl+C, before starting another session` |

While the agent works, `/plan` alone shows the plan, and the other forms of `/plan` say to wait.

A command file you wrote is sent to the model as a message. [Ctrl+C and steering](interrupting.md) explains
what typing while Umbra works does.

### Notices

| Notice | When |
|---|---|
| `model <name> from the next model call` | `/model <name>` while the agent works |
| `<mode> mode` | `/mode <name>` |
| `unknown mode 'x'. Use confirm, yolo or human` | `/mode x` with a name Umbra does not have |
| `effort <level> from the next model call (<what it sends>)` | `/effort <level>` |
| `effort default from the next model call: the provider's own settings apply` | `/effort default` |
| `Umbra updates and restarts when this turn ends` | `/update` while the agent works |

### The first prompt and the inline view

The first prompt is the one Umbra asks for when you start it with no task. What a command does there
depends on the view.

In the fullscreen view, `/config`, `/model`, `/mode`, `/mcp`, `/effort`, `/skills`, `/help` and
`/resume` work as they do while the agent is idle. `/update` starts the update. `/clear` and
`/compact` print `nothing to clear or compact yet`. `/quit` ends Umbra with the error
`no task given`. `/hooks`, `/remember` and `/forget` print `that command opens in the fullscreen view`
and do nothing else, even though the fullscreen view is already on.

In the inline view only `/resume <id>`, `/update`, `/quit`, `/clear` and `/compact` act as above.
Every other built in command prints `that command opens in the fullscreen view`. A command file and
a skill work in both views.

At a follow up prompt in the inline view, `/mode`, `/model`, `/config`, `/mcp` and `/skills` with no
argument print `/<name> opens in the fullscreen view`, and `/effort` with no argument prints the
choices. [The inline view](terminal.md#the-inline-view) lists the commands that work there and
explains when Umbra prints inline.

`/remember` and `/forget` given as the task on the command line run against the project memory with
no model call and no session.

## What runs when a name matches

A line that starts with `/` is looked up in this order:

1. A built in command.
2. A command file, which sends its prompt to the model.
3. A skill, which sends the model the instruction to use it.

A line that starts with `/` but names nothing is sent to the model as typed. A path such as
`/etc/hosts` starts with `/` and works the same way.

A skill started this way sends the model `Use the <name> skill. Its folder is <folder>. Its SKILL.md
says:` followed by the skill's text and `ARGUMENTS: <argument text>`.

## Writing your own command

A command file is a Markdown or TOML file in one of the command folders. The file's name decides
the command's name. The text of the file, with the argument placeholders replaced, is what the model
receives in place of the line you typed.

### Where the file goes

For a command only you use, put the file in `~/.umbra/commands`. For a command a repository shares,
put it in `.umbra/commands` at the project root. Umbra also reads the command folders of other tools,
such as `.claude/commands` and `~/.codex/prompts`. [Where command files are searched](discovery.md)
lists every folder and the order Umbra searches them. A project command overrides a user command with
the same name.

Only files that end in `.md` or `.toml`, in lower case, are read. A command file in a folder
below the project root, such as `src/.umbra/commands`, is not read. Project commands are read at the
project root only. The project root is the nearest folder at or above the working folder that holds
`.git`.

### The name of the command

The name is the path of the file inside the command folder, without its extension. A slash or a
backslash in the path becomes a colon. A `.prompt` before the extension is removed.

| File in a command folder | Command |
|---|---|
| `fix-issue.md` | `/fix-issue` |
| `git/commit.md` | `/git:commit` |
| `review.prompt.md` | `/review` |
| `team/qa/smoke.toml` | `/team:qa:smoke` |

Umbra looks up to three folders deep. Two files with the same command name are not both used: the
first one found is, and `umbra commands` lists it.

### A Markdown command file

A Markdown file can start with a frontmatter block between two `---` lines, the first on the first
line of the file. Everything after the block is the prompt. A file with no frontmatter, or with an
opening `---` and no closing one, is all prompt.

| Frontmatter field | What it does |
|---|---|
| `description` | One line the command popup shows next to the name. Umbra uses the first line and cuts it to 200 characters. With no description the popup shows `Run <path of the file>`. `/help` does not list command files |

Umbra reads no other frontmatter field. A field from another tool, such as `allowed-tools`,
`model` or `argument-hint`, is ignored and does not change what the command does.

### A TOML command file

A TOML file, the format Gemini CLI uses, has a `prompt` key and an optional `description` key:

```toml
description = "Write a commit message for the staged changes"
prompt = """
Look at the staged changes with `git diff --staged`.
Write a commit message with a one line summary and a short body. Do not commit anything.
"""
```

A TOML file with no `prompt` key is dropped. The Gemini forms `!{command}` and `@{file}` in a prompt
are not supported, and Umbra sends them as written.

### Arguments

Everything typed after the command name is the argument text. These placeholders put it in the
prompt:

| Placeholder | Replaced with |
|---|---|
| `$ARGUMENTS` | The whole argument text |
| `{{args}}` | The whole argument text |
| `$1` to `$9` | The first to the ninth word of the argument text |
| `$ARGUMENTS[0]` to `$ARGUMENTS[8]` | The first to the ninth word, counted from 0 |

Words are split at any white space. Quotes do not group words, so `"two words"` is two words. A placeholder for
a word that was not typed becomes an empty string. `$10` is `$1` followed by a zero. A command file
with none of these placeholders and an argument text that is not empty gets the text added at the
end:

```text
<the prompt of the file>

ARGUMENTS: <the argument text>
```

A command typed with no argument sends the prompt with every placeholder replaced by an empty string.

### Name clashes

| Clash | Result |
|---|---|
| A command file named like a built in command, such as `help.md` | The built in command runs. The command file can never run, but `umbra commands` still lists it |
| A command file and a skill with the same name | The command file runs. The popup lists only the command file |
| Two command files with the same name | The first one found runs. A project folder is searched before a user folder |

Choose a name that is not on the list of built in commands. `/exit` is a built in name too.

### Checking that Umbra found the command

`umbra commands` lists every command file with the tool its folder belongs to and its path:

```bash
umbra commands
umbra commands --cwd ~/projects/shop
```

A command is missing from the list when its file does not end in `.md` or `.toml`, when its folder is
not one the search order lists, when `--no-source` or a `[sources]` entry turned off the tool whose
folder it is in, or when `commands.enabled = false` is set. [Discovery](discovery.md#checking-what-umbra-found)
explains the checks.

Typing `/` in Umbra opens the command popup, which lists the command as `custom` with its description:

```text
 › /fix-issue          custom   Fix a numbered issue and run the tests
```

## Where to go next

- [The terminal view](terminal.md): the command popup, the pickers and every key.
- [Skills](skills.md): instructions the model can start by itself, and that you can start with `/<skill name>`.
- [Where Umbra looks for files](discovery.md): the folders for command files, skills and instruction files.
