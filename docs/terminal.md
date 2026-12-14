# The terminal view

This page describes everything on Umbra's screen in a terminal: the header, the transcript, the
pickers, the configuration modal, the status bar, what Umbra prints when it does not take over the
screen, and every key. [Slash commands](slash-commands.md) lists the commands that start with `/`.
[How replies are drawn](rendering.md) shows how Markdown, math, diagrams and code appear in a reply.

## Terms used on this page

| Term | Meaning |
|---|---|
| Fullscreen view | Umbra's screen on the terminal's alternate screen, the way `vim` and `less` draw |
| Inline view | Printing below the shell prompt, or into a pipe, with no fullscreen view |
| Transcript | The scrolling record of the session |
| Command group | Consecutive shell commands shown as one collapsed row |
| Popup | The list of commands or choices that opens above the input line while you type a `/` |
| Picker | A list to choose from, above the input line |
| Overlay | A picker, the MCP panel, the update prompt or the configuration modal |

## The fullscreen view

In a terminal Umbra opens on the alternate screen, the way `vim`, `less` and Claude Code's
fullscreen mode do. The session starts on a clean screen. Scrolling up shows the conversation and
never the shell's earlier output. When Umbra exits, the shell's screen comes back as it was, with
the `trajectory <path>` line printed under it.

The screen has four parts, from top to bottom:

```text
┌──────────────────────────────────────────────────────────────┐
│ transcript: the header, your prompts, replies, command groups │
│                                                              │
│ a popup, a picker or a panel, when one is open               │
│ ❯ the input line, always there                               │
│ context ███░░░  12% · 24.1k / 200k │ 0:42 │ $0.01 │ haiku-5-5  │
└──────────────────────────────────────────────────────────────┘
```

The input line is there while the agent works, so a message can be typed at any time. The status
bar is the last row. A popup, a picker, the MCP panel or the update prompt takes at most half the
screen, and sits above the status bar. The configuration modal is centered.

`--no-fullscreen`, `fullscreen = false` or `UMBRA_FULLSCREEN=0` prints inline below the shell prompt
instead. A pipe, `--quiet` and `TERM=dumb` always get the inline view. [The inline view](#the-inline-view)
describes it.

## The header

The header is the first block of the transcript and scrolls with it. It shows the umbra logo, the
version, and these rows:

| Row | What it shows |
|---|---|
| `model` | The model of this session, ending with `▾`. It ends with `· effort <level>` while a level is sent. A click on the row, or `/model`, opens the model picker |
| `folder` | The folder Umbra works in |
| `mode` | `confirm`, `yolo`, `human` or `refuse`. While Umbra is planning, `planning` follows the mode, for example `confirm · planning` |
| `skills` | How many skills were found |
| `mcp` | The state of the MCP servers, from the table below. A click on the row, or `/mcp`, opens the MCP panel |

| Text on the `mcp` row | What it means |
|---|---|
| `none` | No MCP server is defined |
| `⠋ starting 2 of 5` | A spinner while the servers start. The number is how many have started |
| `5 running` | Every server started |
| `4 running · 1 failed` | A server failed. The failed count is in red |
| `3 running · 2 off` | Two servers are switched off in the MCP panel |
| `off` | MCP is off for this run. Only the inline header shows it |

This is the header of a session with the model `haiku-5-5` and one MCP server that failed to start:

```text
umbra v1.3.0
model   haiku-5-5 ▾
folder  /home/you/project
mode    confirm
skills  1
mcp     1 running · 1 failed
```

The logo's cream letters show first, and its green, yellow, orange, red and blue stripes appear one
at a time over about 1.4 seconds. The input line takes typing during that time. The header sits in a
rounded box with `by Black Rainbow Labs` under the logo. A hint line follows it:

```text
Ctrl+C interrupts · / lists commands · Tab moves through the transcript · drag to copy
```

| To | Do this |
|---|---|
| Show the finished logo at once | `UMBRA_BANNER_ANIMATION=0` |
| Leave the header out | `banner = false`, or `UMBRA_BANNER=0` |
| Show the header when the output goes to a pipe | `UMBRA_BANNER=1` |

The logo goes beside the text when both fit, above the text when only the logo fits, and is left
out in a terminal narrower than 60 columns. A row that is wider than the box is cut with `…`. A
terminal that does not report 24 bit color through `COLORTERM` gets the closest of the 256 colors.

## The transcript

The transcript shows your prompts after a `❯`, the model's replies after a `●`, and the commands
and tool calls under the reply that asked for them:

```text
❯ list the files

● I will list the files.
 ▸ ✔ Ran 1 shell command · 0:00

● Found **two** files: `notes.txt` and `src`.
```

A reply is drawn from its Markdown. [How replies are drawn](rendering.md) shows each element.

### Command groups

Consecutive shell commands are one collapsed row:

```text
 ▸ ✔ Ran 2 shell commands · 0:42
 ▸ ✔ Ran 3 shell commands. ✖ 1 failed · 0:42
 ▸ ⠋ Running 4 shell commands
```

| What you see | What it means |
|---|---|
| `▸` | The group is closed. `▾` means it is open |
| `✔` | The group's commands ran |
| `✖ 1 failed` | One command exited with a code other than 0, or ended with an error such as a timeout. The red mark sits next to the count of failed commands, not at the start of the row |
| `1 not run` | The mode or you refused to run one command |
| A spinner and `Running` | A command of the group is running |
| `0:42` | The total time of the commands, as `m:ss` |
| `and 1 MCP call` | The group also holds an MCP tool call |

A click on the row, or Enter when it has focus, shows one row for each command with its time and
exit code. A reply with text between two commands closes the group, so the order on the screen is the
order things happened.

```text
 ›▾ ✔ Ran 1 shell command · 0:00
   ▸ $ ls   0:00  exit 0
```

Opening a command shows the whole command, colored as shell, and its output, with an end line
`exit N · m:ss`, or `not run: <reason>` when the command did not run. A command with no output shows
`(no output)`. Umbra shows the first 400 rows of the output and then
`… N more rows; the trajectory file has the whole output`.

### Marks

| Mark | Meaning |
|---|---|
| `▲` in yellow | A warning |
| `✖` in red | A failure |
| `·` in dim | A note, such as `· refuse mode` |
| `↻` | A compaction that freed space |
| `↺` | A reply with no usable command, sent back to the model |
| `+` | An attached image |
| `›` at the start of a line | A line you typed while the agent worked, which Umbra added to the conversation |

### How a turn ends

A turn that ends normally prints no summary line. A turn that stops for another reason prints one
line that says why:

| Line | Why |
|---|---|
| `▲ Interrupted` | You pressed Ctrl+C and ended the turn |
| `■ Ended` | The session was ended |
| `✖ Stopped: the step or cost limit was reached` | A limit from the configuration |
| `✖ Stopped: the time limit was reached` | `wall_time_limit_seconds` ran out |
| `✖ Stopped: the model replied without a usable command too many times in a row` | `max_consecutive_format_errors` was reached |
| `✖ Stopped: <first line of the error>` | The model call failed |

`--verbose`, or `verbose = true`, shows more detail. In the fullscreen view it shows the whole text
of a format error. [The inline view](#the-inline-view) lists what it adds there.

The transcript keeps the newest 20,000 rows. When it grows past that, the oldest blocks are dropped
from the screen. The session file keeps everything. While the view is scrolled up, new output does
not move it, and a line under the transcript says how many rows are below:

```text
↓ 12 more rows below · PageDown, the mouse wheel or Ctrl+End to return
```

## Commands that start with `/`

Typing `/` as the first character opens a popup above the input line. [Slash commands](slash-commands.md)
lists every command and explains how to write your own. These are the ones used most:

| Command | What it does |
|---|---|
| `/model [name]` | Opens the model picker, or switches to the named model |
| `/mode [confirm, yolo, human, refuse]` | Switches the mode, or opens a picker |
| `/plan <request>` | Plans the request before doing it. See [Plan mode](plan-mode.md) |
| `/plan` | Shows the saved plan. Works while the agent works |
| `/plan approve` | Carries out a plan that is ready, in the same conversation |
| `/plan edit` | Names the plan file. When you change that file, the edited text is the plan that gets approved |
| `/plan cancel` | Leaves plan mode. The next message is done without a plan |
| `/effort [level]` | Sets how much the model thinks for this session, or opens a picker |
| `/clear` | Saves this session and starts a new one with an empty history |
| `/compact [focus]` | Summarizes the history now |
| `/resume` | Opens the session picker |
| `/config` | Opens the configuration modal |
| `/mcp` | Opens the MCP panel |
| `/help` | Lists the commands and the keys |

A command works on a follow up prompt and while the agent works. On the first prompt a few commands
print a notice instead. [The first prompt](slash-commands.md#the-first-prompt-and-the-inline-view) lists them. The commands
that only change the screen run at once while the agent works. A command that needs the agent to be
idle is refused with a one line notice. [While the agent works](slash-commands.md#while-the-agent-works)
lists which is which. The short commands inside the confirm, human and Ctrl+C prompts (`/y`, `/u`,
`/c`, `/q`, `/h`) are not slash commands. [The prompts](#keys-at-the-confirm-prompt) explains them.
While the agent works, `/plan` alone shows the plan, and the other forms of `/plan` say to wait.

### The command popup

The popup holds up to 8 rows with three columns: the name, its kind and a description. Names that
start with the typed text come first, then names that contain it, and case does not matter.

| Kind | What the row is |
|---|---|
| `command` | A command Umbra has |
| `custom` | A command file you wrote. The description is the file's `description`, or `Run <path>` when it has none |
| `skill` | A skill. The description is the skill's description, or `A skill` when it has none |

After a space, the popup shows the choices for the argument of `/effort`, `/model`, `/mode` and
`/resume`. The kinds of those rows are `current`, `default`, `level`, `named`, `model`, `mode` and
`session`. [Choices after the command name](slash-commands.md#choices-after-the-command-name) lists
them. A second word closes the popup.

## Pickers

`/model`, `/mode`, `/effort`, `/resume` and `/skills` open a list above the input line. The title
names the list, for example `▾ Model: haiku-5-5`, and a hint line shows the keys. [The picker
keys](#keys-in-a-picker) are below.

**The model picker** lists the models from `[models.<name>]` and `models = [...]` in the config,
then the current model when it is in neither, marks the current one, and ends with `Other...` for a
`provider/model` typed by hand. Enter on `Other...` opens a field for the text. A model whose
credential is missing shows the error, and the model does not change. A model chosen while the agent
works applies from the next model call. The choice lasts for the session and is not written to the
config file. See [Models](providers.md).

**The mode picker** lists the four modes with what each does:

| Mode | The row says |
|---|---|
| `confirm` | ask before each command |
| `yolo` | run commands without asking |
| `human` | you type the commands |
| `refuse` | refuse every command without asking |

See [Modes](modes.md).

**The effort picker** lists `default` and the levels the model in use takes, each with the field it
sends, such as `reasoning_effort = high` or `thinking on, at most 8000 reasoning tokens`. `default`
sends nothing, so the provider's own settings apply. The level applies from the next model call and
lasts for the session; it is not written to the config file. A level the model does not take is
refused with the levels it does:

```text
· gpt-5.1 does not take effort max. It takes none, low, medium, high
```

**The skills picker** lists the skills with their descriptions. Enter puts `/<skill> ` in the input
line.

**The session picker** lists up to 50 sessions of this folder, newest first, with two rows for each
session: its title with the age, the model and the number of model calls, and under it a one
sentence summary. This is a picker of two sessions after typing `/resume`:

```text
 Resume a session                              ↑↓ move · Enter resume · type to filter · Esc cancel
 › add a --json option to the export command                            3s ago · haiku-5-5 · 1 call
   fix the failing parser test                                          4s ago · haiku-5-5 · 1 call
```

Typing `add` filters the list, and a filter with no match shows `nothing matches`. `umbra resume`
opens the same picker at the start. Esc then ends Umbra. See [Sessions](sessions.md#sessions).

## The MCP panel

`/mcp`, or a click on the `mcp` row of the header, opens a panel with a switch between **this
session** and **all sessions**, then one row for each server: a checkbox, the name, the state, the
number of tools, and for a failed server the first line of the error.

```text
 MCP servers                       Space toggles · s switches scope · r restarts · Esc closes
   applies to  (•) this session   ( ) all sessions
 › [x] notes   running   2 tools
   [x] search  ✖ failed  could not start MCP server 'search': program not found (3s ago)
```

The state of a server reads `starting` with the seconds so far, `running` with the number of tools,
`✖ failed` with the first line of the error and how long ago it failed, or `off`. With the **all sessions** scope a server that the project's file
turns off reads `off in the project file`. With no server defined, the panel reads
``No MCP server is defined. `umbra mcp` lists where Umbra looks.`` [MCP](mcp.md#the-mcp-panel)
explains what each scope changes. [The panel keys](#keys-in-the-mcp-panel) are below.

When a server failed to start, the status bar shows `▲ 1 MCP error` at its right edge. A click on it
lists each failed server with its error and its log file:

```text
 MCP errors   Enter, a click or Esc closes · /mcp restarts
```

## The configuration modal

`/config` opens a modal, centered on the screen. Its title row reads `Configure Umbra` and shows the
scope of the file being edited, `scope: User` or `scope: Project`. The sections are on the left and
the fields of the selected section are on the right. Every setting in
[Configuration](configuration.md) is a field in it.

The sections are Models, Providers, Compaction, MCP, Behavior, Display, Environment, Discovery,
Images and Templates. The footer reads:

```text
↑↓ move · Tab switch pane · Enter edit · Ctrl+S save · Ctrl+T file · Esc close
```

The MCP section shows a checkbox for each server found. Each provider has a Test button that checks
the credential, checks that the server answers, and asks for a "Say hello." completion. See
[Testing a provider](providers.md#testing-a-provider). A click works on a section, on a field and on
the scope label. [The modal keys](#keys-in-the-configuration-modal) are below.

Ctrl+S writes only the changed keys. The comments and the order of keys in the file are kept. The
file is the user file `~/.umbra/config.toml` or the project file `<project>/.umbra/config.toml`,
whichever the scope names.

## The status bar

```text
 context ████████░░░░░░░░░░░┊░░░░  33% · 42.6k / 128k │ ⠋ 3:07 │ $0.43 │ qwen-3.8 │ week ███░░░ 23%        ▲ 1 MCP error
```

The status bar is the last row of the fullscreen view.

| Part | What it shows |
|---|---|
| context bar | How full the context window is. The bar fills in eighths of a cell, and `┊` marks where compaction starts. The label reads `compacting` during a compaction |
| `33% · 42.6k / 128k` | The estimated size of the next request, as a share of the window and in tokens. Compaction is decided on this number |
| `3:07` | The agent time, as `m:ss`, or `h:mm:ss` from one hour. It counts only while the agent works, so it does not move while Umbra waits for you. It adds up across turns and across a resume. A spinner shows while the agent works |
| `thinking, about 200 tokens` | After the agent time, while a Claude model thinks: the API's estimate of the reply's thinking tokens so far. It goes away when the reply's text or tool call starts |
| `$0.43` | The cost of the session. Left out for a free local model |
| model | The model's short name: the part after the last `/` or `\`, cut to 28 characters |
| `week ███░░░ 23%` | The share of the weekly limit used, for a Claude login only. `usage.enabled = false` turns it off. See [Models](providers.md#claude) |
| `▲ 1 MCP error` | At the right edge, in red, only when an MCP server failed to start. A click on it, or Enter on it, lists each failed server with its error and its log file |

| Bar | Color |
|---|---|
| Context bar | Green while the request is under 60% of the compaction point, yellow under 85%, and red past that. With compaction off the same limits apply to the context window |
| Weekly usage bar | Six cells. Green below 70%, yellow below 90%, red from 90%, dim when the last poll was refused or is old |

[Usage details](#keys-at-the-input-line) open from the keyboard with Tab and Enter on the usage box.
They show a line such as this one:

```text
weekly usage 23% · resets in 3d 4h · 5 hour window 12% · not updated recently
```

When the terminal is narrow, the parts get shorter or are left out in this order, from the first to
change to the last:

1. The weekly usage bar shrinks to `week 23%`.
2. The thinking estimate is left out.
3. The cost is left out.
4. The model is left out.
5. The weekly usage is left out.
6. The context bar shrinks, to 24 cells with its label, then to 16 cells with its label, then to 10
   cells with no label, then to the percent alone.

The agent time and the MCP error box stay. A notice such as the count of copied characters goes at
the right edge, before the MCP error box, and takes room from the other parts. The context bar and
its numbers are left out when the model's context window is not known.

Umbra writes only the rows of the screen that changed since the last frame, and writes nothing when
no row changed. All the keys and mouse reports that arrive together are drawn as one frame, so a
fast turn of the mouse wheel moves the view at once, even in a terminal that draws slowly. A
notice in the status bar shows for two seconds. Frames are also drawn every 100 milliseconds while
something on the screen moves, such as a spinner, the agent time, a starting MCP server, the logo
reveal or a notice. `UMBRA_TICK_MS` changes that interval, and `0` turns the timer off. Umbra checks
the terminal size every 200 milliseconds and writes the whole screen again after a resize. It also
writes the whole screen again when a frame has a change and two seconds have passed since the last
whole write.

| To | Do this |
|---|---|
| Turn the status bar off | `--no-status-bar`, `status_bar = false`, or `UMBRA_STATUS_BAR=0` |
| Draw it into a pipe, as the tests do | `UMBRA_STATUS_BAR=1` |

## The update prompt

When Umbra finds a newer release, a prompt above the input line reads
`▲ Umbra <new> is available. You have <current>.` and offers **Install and restart**, **Remind me
tomorrow** and **Skip this version**. It opens once for each session and version, when the agent is
idle, nothing else is open and the input line is empty. Install downloads the release for this
machine, checks it against the release's `SHA256SUMS`, replaces the program, and starts the new
version with `--resume` on the same session. It does the same as typing `/update`. `updates.check = false` or
`UMBRA_UPDATE_CHECK=0` turns the check off. See [Configuration](configuration.md#settings). [The
update prompt keys](#keys-at-the-update-prompt) are below.

## Selecting and copying text

With the mouse on, a plain drag selects text, a double click selects a word and a triple click
selects a row. The selection is drawn in reverse video and follows the text when the view scrolls.
A drag past the top or bottom edge scrolls. When the button is released Umbra copies the text to the
clipboard, with wrapped rows of one line joined, and the status bar says `copied 120 characters` for
two seconds. Any key or click clears the selection.

Umbra copies through an OSC 52 escape sequence and through the system clipboard: `pbcopy` on macOS,
`wl-copy`, `xclip` or `xsel` on Linux, and the Windows clipboard. When neither works, the status bar
says `copy failed; hold <Shift|Option|Fn> to select with the terminal`.

The terminal's own selection still works with its modifier key held: Shift in Windows Terminal and
most Linux terminals, Option in iTerm2, Fn in Terminal.app.

| To | Do this |
|---|---|
| Turn mouse reporting off anywhere | `mouse = false`, `--no-mouse` or `UMBRA_MOUSE=0`. The terminal then selects text itself, and everything is done with the keyboard |
| Turn the mouse on in a classic Windows console window | `UMBRA_MOUSE=1`. In conhost the mouse is off by default and quick edit stays on, so a drag uses the console's own selection |

Windows Terminal and other terminals that use a pseudoconsole get the mouse.

## The inline view

Umbra prints inline, below the shell prompt, in these cases:

| Case | How to get it |
|---|---|
| The output goes to a pipe or a file | Automatic |
| Quiet output | `-q` or `--quiet` |
| The terminal says `TERM=dumb` | Automatic |
| You want the output in the scrollback of the shell | `--no-fullscreen`, `fullscreen = false` or `UMBRA_FULLSCREEN=0` |

The header is printed only at a terminal. A pipe gets it with `UMBRA_BANNER=1`.

### What it prints

Each prompt, reply, command and result is printed when it occurs. This is the output of
`umbra "list the files"` with the output going to a pipe:

```text

❯ list the files

● I will list the files.
  $ ls
  ⎿  notes.txt
     src

● Found **two** files: `notes.txt` and `src`.
  session /home/you/.umbra/trajectories/1796594256612.traj.journal.jsonl
```

| Line | What it is |
|---|---|
| `❯ <task>` | Your task |
| `● <reply>` | The model's reply. At a terminal it is drawn from its Markdown. Into a pipe it is the Markdown source, as the model wrote it |
| `  $ <command>` | A shell command, in magenta at a terminal |
| `  → <server>.<tool> <arguments>` | An MCP tool call |
| `  ⎿  <output>` | The result of a command or a tool |
| `  exit 1` | A command that failed, in red |
| `  (no output)` | A command that printed nothing |

Umbra prints the first 10 lines of a result, each cut to the width of the terminal or to 400
characters, and then `… N more lines (--verbose shows more)`. With `--verbose` the result is up to
2,000 characters, and each model call is preceded by a dim line such as `step 1 · $0.0000`. After
the last reply `--verbose` prints a line that sums up the run:

```text
  · exit status Replied · 2 model calls · tokens in/out 0/0 · 0 compactions
```

The last line names the file the session is saved in. It reads `session <path>.traj.journal.jsonl`.
When the run saved a trajectory file, with `-o` or by default, and that file is at least as new as
the journal, the line reads `trajectory <path>` instead. [Sessions](sessions.md#where-sessions-are-kept)
explains the two files, and [Files Umbra keeps](files.md) lists every file under `~/.umbra`.

A run that ends for a reason other than a reply prints one of the lines in [How a turn
ends](#how-a-turn-ends), without the fullscreen marks being drawn in color.

### Quiet output

`--quiet` prints only the final text of the last reply, with no header, no `❯` line, no commands and
no session line:

```text
Found **two** files: `notes.txt` and `src`.

To run the tests, use `cargo test`.
```

A run that Ctrl+C interrupts without a terminal on stdin says
`umbra: interrupted. Resume with: umbra --resume <id>` on stderr. [Ctrl+C and
steering](interrupting.md) explains it.

### Asking for a follow up task

In a terminal, a run with no task given asks `What do you want to do?`, and a resumed run asks
`Resuming session <id> (<n> messages). What next?`. After the agent finishes, Umbra prints
`Type a follow up task, or press Enter to quit`, or `Type a follow up task` when `keep_open` is on.
`confirm_exit = false` ends the run when the agent finishes. Lines you type while the agent works are
sent to it at the next step. The hint line reads:

```text
Ctrl+C interrupts · /compact shrinks the history · lines typed while it works go to the next step
```

### Commands in the inline view

Only some commands work in the inline view. This table is for a follow up prompt, after the agent
finished a turn. [The first prompt](slash-commands.md#the-first-prompt-and-the-inline-view) allows
fewer.

| Command | What it does |
|---|---|
| `/clear`, `/compact` | Work as in the fullscreen view. On the first prompt they print `nothing to clear or compact yet` |
| `/effort` | With a level, sets it. With no level, prints the choices |
| `/model <name>`, `/mode <name>` | Switch |
| `/mode`, `/model`, `/config`, `/mcp`, `/skills` with no argument | Print `/<name> opens in the fullscreen view` |
| `/resume <id>` | Resumes the session. With no id the command prints a warning that tells you to wait for the agent |
| `/help`, `/hooks`, `/remember`, `/forget`, `/update`, `/quit` | Work as in the fullscreen view |
| A command file or a skill | Works as in the fullscreen view |

On the first prompt in the inline view, every built in command except `/resume <id>`, `/update`,
`/quit`, `/clear` and `/compact` prints `that command opens in the fullscreen view`.

### The prompts

The confirm, human and Ctrl+C prompts are the same in both views. In the fullscreen view they appear
above the input line. In the inline view they are printed in the output and read from the terminal.
[Keys at the confirm prompt](#keys-at-the-confirm-prompt) lists their answers.

When a step or cost limit stops the run in a terminal, Umbra asks:

```text
Limit reached (steps N, cost $X). New limits as `steps,cost` (0 means none), or Enter to stop:
```

`N` and `X` are the limits that were reached. Typing `50,0` carries on with a limit of 50 steps and no cost limit.

### The status bar in the inline view

The status bar is drawn under the output at a terminal, and a final status line is printed when the
run ends. `--no-status-bar`, `status_bar = false` and `UMBRA_STATUS_BAR=0` turn it off.

## Keys

The keys depend on what is open. Each subsection names its context.

### Keys at the input line

| Key | What it does |
|---|---|
| Enter | Send the line. A paste keeps its line breaks, which show as `↵`. The input line takes at most 5 rows |
| Left, Right | Move the cursor |
| Home, Ctrl+A | Move to the start of the line |
| End, Ctrl+E | Move to the end of the line |
| Alt+Left, Alt+Right, Ctrl+Left, Ctrl+Right, Alt+B, Alt+F | Move by a word |
| Backspace, Delete | Delete a character |
| Ctrl+U | Delete the whole line |
| Ctrl+K | Delete to the end of the line |
| Ctrl+W | Delete the word before the cursor |
| Up | Goes to an earlier prompt, up to 200 back, when the cursor is on the first row of the input line and the view is not scrolled up. Otherwise it scrolls the transcript one row |
| Down | Goes to a later prompt once Up has gone into the earlier prompts, and back to the text you were typing after the newest one. Otherwise it scrolls the transcript one row |
| PageUp, PageDown | Scroll the transcript a screen at a time |
| Mouse wheel | Scroll three rows |
| Ctrl+Home, Ctrl+End | Jump to the top, or to the newest output |
| Esc | Scroll to the newest output, and close the MCP error list and the usage details |
| Tab, Shift+Tab | Move focus through the parts you can click. They go first to the status bar boxes, which are the MCP error box and the usage box, then to the transcript from the newest row to the oldest: command groups, runs, and the `model` and `mcp` rows of the header. The focused part has a `›` marker |
| Enter or Space on a focused part | Does what a click does |
| Esc, typing a character, or any editing or cursor key | Gives focus back to the input line. Up, Down, PageUp, PageDown, Ctrl+Home and Ctrl+End keep the focus and scroll |
| Ctrl+D on an empty line | Ends the input. At the follow up prompt and at the human prompt this ends the session |
| Ctrl+D with text | Deletes the character under the cursor. At the end of the text it does nothing |
| Ctrl+C | Stops what is running and asks for a comment. See [Ctrl+C and steering](interrupting.md) |

Every part that can be clicked can also be used from the keyboard.

### Keys in the command popup

| Key | What it does |
|---|---|
| Up, Down | Move in the list |
| Tab | Complete the name and add a space |
| Enter on a partial name | Complete the name and add a space |
| Enter on a complete name | Run it |
| Enter right after `/<command> ` with nothing typed | Run the command with no argument, which opens its picker |
| Esc | Close the popup and keep the text |

The popup is turned off at the confirm prompt and at the human prompt.

### Keys in a picker

| Key | What it does |
|---|---|
| Up, Down, Tab, Shift+Tab | Move |
| Enter | Choose |
| Typing | Filter the list, ignoring case. Names that start with the text come first, then rows whose name or description contains it |
| Backspace | Delete the last character of the filter |
| Esc | Close. In the `Other...` field of the model picker, Esc goes back to the list and Enter confirms |

### Keys in the configuration modal

| Key | What it does |
|---|---|
| Up, Down | Move between sections, or between fields. Headings are skipped |
| Left, Right, Tab, Shift+Tab | Switch between the section list and the fields |
| Enter or Space on a section | Move into its fields |
| Enter or Space on a field | Does what the field kind needs, from the list below |
| In a text field: Enter, Esc, Ctrl+U, Backspace | Confirm the text, cancel the edit, clear the text, delete a character |
| In a list: Up, Down, Enter or Space, Esc | Move, choose, close the list without a change |
| Ctrl+S | Save. Only the changed keys are written, and the comments and key order in the file are kept. With no change it says `Nothing to save.` |
| Ctrl+T | Switch between the user file `~/.umbra/config.toml` and the project file `<project>/.umbra/config.toml` |
| Esc | Close. With unsaved changes Umbra asks `Unsaved changes: s save · d discard · Esc keep editing`, and `s`, `d` and Esc are the only keys it takes |

What Enter or Space does on each kind of field:

| Field | What it does |
|---|---|
| A checkbox such as `[x]` | Flips it. The change is kept until Ctrl+S |
| A choice marked `▾` | Opens a list of the values |
| A model marked `▾` | Opens a list of known models, ending with `Custom...`. Choosing `Custom...` opens a text field |
| A number, percent, URL, text, list or map setting | Opens a text field that holds the current value. Enter checks the text. A text that does not fit the setting shows its error under the field and the field stays open |
| A key or token setting | Opens an empty text field, so the saved value is never shown |
| An MCP server in the MCP section | Flips its checkbox for every session |
| `Add a provider`, `Add a model` | Opens a field for a name. Only letters, digits, `-` and `_` are accepted. A new provider starts with `kind = "openai"` and `base_url = "http://localhost:8080/v1"`. A new model starts with provider `anthropic` and model `claude-sonnet-5-5` |
| `Remove <name>` on a named model | Removes the model from the unsaved changes. Ctrl+S writes the removal |
| `Test <name>` on a provider | Runs the test on another thread and shows each step under the provider list as it finishes |

The right edge of each setting says where the value comes from: `default`, `user file`, `project file`,
`changed` for a change not yet saved, or `applies to the next session` for a saved setting that the
running session does not take. Esc does not stop a test that is running.

### Keys in the MCP panel

| Key | What it does |
|---|---|
| Up, Down, Tab, Shift+Tab | Move between servers |
| Space, or a click on the server's row | Switch the server on or off. With the **all sessions** scope Umbra also writes the choice to `~/.umbra/config.toml` |
| `s`, Left, Right, or a click on the scope row | Switch the scope between this session and all sessions |
| `r` | Restart a failed server |
| Enter on a failed server | Show its whole error and the path of its log. A second Enter hides them |
| Esc | Close |

### Keys at the update prompt

| Key | What it does |
|---|---|
| Left, Right, Up, Down, Tab, Shift+Tab | Choose between Install and restart, Remind me tomorrow and Skip this version |
| Enter, or a click on the choices | Confirm the selected choice. Install sends `/update` |
| Esc | Remind me tomorrow |
| Typing a character, pasting, or Backspace | Close the prompt and send the key to the input line |

### Keys at the confirm prompt

In `confirm` mode, Umbra shows each command and asks:

```text
  $ ls
Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not:
```

| Answer | What it does |
|---|---|
| Enter | Run the commands |
| `/y` | Switch to yolo mode and run |
| `/u` | Switch to human mode. The commands are not run, and you type them |
| `/h` | Print this help |
| `/c` | Not handled at this prompt, although the help lists it. It refuses the commands and sends `/c` to the model as the reason |
| Any other text | Refuse the commands and send the text to the model as the reason |

`/h` prints:

```text
Enter  run the commands
/y     switch to yolo mode and run
/c     confirm mode
/u     human mode: you type the commands
text   reject the commands and send the text to the model
```

### Keys at the human prompt

In `human` mode Umbra asks for the command to run:

```text
command (/c confirm mode, /y yolo mode, /q quit):
```

| Answer | What it does |
|---|---|
| A command | Run it |
| An empty line | Ask again |
| `/c` | Switch to confirm mode |
| `/y` | Switch to yolo mode |
| `/q`, or Ctrl+D on an empty line | Quit |
| `/h` | Print the help |

### Keys at the comment prompt

Ctrl+C stops the run and opens the comment prompt. [Ctrl+C and steering](interrupting.md) explains
every answer.

## Options, settings and environment variables for the screen

| What it changes | Option | Setting | Environment variable |
|---|---|---|---|
| Use the fullscreen view | `--no-fullscreen` turns it off | `fullscreen`, default `true` | `UMBRA_FULLSCREEN=0` turns it off |
| Mouse reporting | `--no-mouse` turns it off | `mouse`, default `true`, and off in a classic Windows console | `UMBRA_MOUSE=0` or `1` |
| The status bar | `--no-status-bar` turns it off | `status_bar`, default `true` | `UMBRA_STATUS_BAR=0` or `1` |
| The header | None | `banner`, default `true` | `UMBRA_BANNER=0` or `1` |
| The logo reveal | None | None | `UMBRA_BANNER_ANIMATION=0` |
| Syntax colors | None | `syntax_highlight`, default `true` | None |
| More detail in the output | `--verbose` | `verbose`, default `false` | None |
| Only the final reply | `-q`, `--quiet` | None | None |
| The weekly usage in the status bar | None | `usage.enabled`, default `true` | None |
| The update prompt | None | `updates.check`, default `true` | `UMBRA_UPDATE_CHECK=0` |
| Asking for a follow up task | `--keep-open` | `confirm_exit`, `keep_open` | None |
| How often a frame is drawn while something moves | None | None | `UMBRA_TICK_MS`, default `100`, `0` turns the timer off |
| Colors | None | None | `NO_COLOR` turns them off. `COLORTERM=truecolor` or `24bit` gives the logo its exact colors |
| The inline view | None | None | `TERM=dumb` |

Two more variables exist for Umbra's own tests. `UMBRA_FORCE_FULLSCREEN=1` and
`UMBRA_FORCE_INTERACTIVE=1` draw the views into a pipe. `UMBRA_CLIPBOARD_FILE` names a file that
receives the copied text instead of the system clipboard. [Command line](command-line.md) lists
the other environment variables.

## Windows notes

- Umbra runs commands with Git for Windows' `bash.exe`. When no bash is found it falls back to
  `cmd /C`.
- Git Bash rewrites an argument that starts with `/` into a Windows path. To run a slash command
  from Git Bash, write `MSYS_NO_PATHCONV=1 umbra /review`. PowerShell and cmd do not do this.
- A classic Windows console window has no mouse reporting by default. `UMBRA_MOUSE=1` turns it on.

## Where to go next

- [Slash commands](slash-commands.md): every command, and how to write your own.
- [How replies are drawn](rendering.md): Markdown, footnotes, math, Mermaid diagrams and syntax colors.
- [Ctrl+C and steering](interrupting.md): stop a run, steer it, and the comment prompt.
- [Sessions](sessions.md): save, resume and export a session.
- [Images](images.md): attach images to a task.
- [Troubleshooting](troubleshooting.md): problems with the screen and their fixes.
- [Configuration](configuration.md): every setting this page names.
