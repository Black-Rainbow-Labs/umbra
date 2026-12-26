# Sessions

This page explains how Umbra saves a conversation, where the files are, and how to list, resume, copy and export a session.

A session is one conversation with the model, from the first task to the last follow up task. Umbra saves it after every step, so any run can be continued, including one that was interrupted or crashed.

```bash
umbra sessions                       # this folder's sessions, newest first
umbra resume                         # pick one from a list with a title and a summary
umbra resume 1796594016574           # resume one directly, by its id or the start of it
umbra --continue "now add a test"    # the newest session in this folder, with a new task
```

`umbra sessions` printed this list in a run of Umbra 1.3.0. The model name is the name of a scripted model, and the folder name is shortened:

```text
2 sessions in /home/you/project. Resume one with umbra --resume <id>

1796594017719  0s ago     Replied        1 calls  haiku  add a test for the cart
1796594016574  1s ago     Replied        1 calls  haiku  what is in this folder?
```

Each line holds the session id, how long ago it was last written (`45s ago`, `12m ago`, `3h ago`, `2d ago`), the status of its last turn, the number of model calls, the model, and the start of its first task. The status is `unfinished` for a session that was closed or killed before its turn ended.

## Terms used on this page

| Term | Meaning |
|---|---|
| Session id | The start time in milliseconds, such as `1796594016574`. You can use the first digits when they match one session |
| Journal | The file Umbra appends to after every step. It holds the whole conversation. Resume reads it |
| Trajectory | The whole session as one JSON file, in mini-swe-agent's trajectory format. It is written only when you ask for it |
| Index entry | A small file with a session's folder, model, title and totals, so a list does not read the large files |
| Fork | A copy of a session's history that continues as a new session |

## Where sessions are kept

| File | What it holds |
|---|---|
| `~/.umbra/trajectories/<id>.traj.journal.jsonl` | The journal: one line appended after every step, so a crash loses at most the step in progress. Resume reads it |
| `~/.umbra/trajectories/<id>.traj.json` | The trajectory. `-o <file>` or the `output` setting writes it at the end of each turn, and `umbra export <id>` writes it from the journal at any time. A session saved with neither has only its journal |
| `~/.umbra/sessions/<id>.json` | The index entry: the folder, model, first task, title, summary, status, number of calls, cost, the MCP servers turned off and the agent time. It is written at the first step, at most every 30 seconds while a turn runs, and when a turn ends |
| `~/.umbra/control/<id>/` | Only while a terminal session runs: what `umbra session` reads and writes. See [Command line](command-line.md) |

`~/.umbra` is the `.umbra` folder in your home folder. `-o <file>` or `output` puts the trajectory at that path, and the journal is written next to it. [Files Umbra keeps](files.md) lists every other file and folder Umbra writes.

A session that was killed or closed in the middle of a turn keeps the index entry it last wrote. `umbra sessions`, `umbra resume` and an editor's session list read the journal of an unfinished session whose journal is newer than its index entry, and save the number of calls, the cost and the message count from it. A session that ends before its first step, such as an editor session closed without a prompt, removes its empty index file, and a list removes an empty one that is more than a day old.

A folder under `~/.umbra/control/` is removed when its session ends. At the next session start, Umbra also removes a folder whose process has ended or that was not written for 7 days. On Windows a folder counts as running until it is 7 days old.

[Architecture](architecture.md) describes the trajectory file field by field.

### Sessions that are not saved

`sessions.save = false` writes no journal and no index entry, so nothing of the conversation stays on disk when the session ends. Such a session cannot be listed, resumed, copied or loaded by an editor, and [memory](memory.md) does not store it. Memory is off for such a session unless a config file sets `memory.enabled = true`, and then it keeps [notes only](memory.md#notes-without-saved-sessions). A trajectory file you ask for with `-o <file>` or `output` is still written.

## Listing sessions

| Command | What it does |
|---|---|
| `umbra sessions` | Lists this folder's sessions, newest first |
| `umbra sessions --all` | Lists every folder's sessions, with the folder on a second line under each |
| `umbra sessions --cwd <folder>` | Lists the sessions of another folder |
| `umbra sessions --json` | Prints the index entries as JSON |

## Resuming a session

```bash
umbra --resume 1796594016574 "and update the docs"
umbra --resume 1796594016 --fork "try it a different way"
umbra --resume 1796594016 --fork --at 6 "try it a different way"
```

| Command | What it does |
|---|---|
| `umbra resume` | Opens the session picker for this folder's sessions. The chosen session runs on the model it recorded, so no model has to be configured |
| `umbra resume <id>` | Resumes that session |
| `umbra resume --all` | The picker with every folder's sessions |
| `-r`, `--resume [session]` | Resumes a session by its id, the start of its id, or a trajectory or journal file. With no value, opens the picker |
| `--continue` | Resumes the newest session in this folder |
| `--fork` | With `--resume` or `--continue`: copies the history into a new session and leaves the old one as it was |
| `--at <n>` | With `--resume` and `--fork`: branches from an earlier point, keeping only the first n messages of the saved history. The system message counts as the first, and `--at 0` keeps that one message |
| `/resume`, `/resume <id>` | Resumes inside the fullscreen view: `/resume` opens the picker, and `/resume <id>` resumes that session |
| `/clear` | Saves this session and starts a new one with an empty history |

`umbra resume` accepts the run options and a task after the id, so `umbra resume <id> "the next task"` resumes a session and gives it a task. In a terminal, a resume with no task asks `Resuming session <id> (<n> messages). What next?`. Without a terminal, a resume with no task stops with `no task given. Pass it as an argument or with -t`.

**The session picker** shows two rows for each session: its title with the age, the model and the number of model calls, and under it a one sentence summary. Up and Down move, Enter resumes, typing filters and Esc cancels. In the fullscreen view, `/resume` lists the 50 newest sessions of the folder and leaves out the session on screen.

The picker needs a terminal that can show the fullscreen view. In other cases:

- `--resume` with no value and no fullscreen view (`--no-fullscreen`, `--quiet`) prints the 10 newest sessions as a numbered list and asks `Session number to resume: `.
- `--resume` with no value and no terminal stops with `--resume needs a session id or path when stdin is not a terminal`.
- `umbra resume` with no terminal prints the list the way `umbra sessions` does on standard output, writes `umbra: a session id is needed when stdin or stdout is not a terminal: umbra resume <id>` on standard error, and exits with code 2.

### What a resume keeps

A resumed session continues in its own folder, with its own model unless `-m` says otherwise, and in the same journal. This works with no model set in `~/.umbra/config.toml` or `UMBRA_MODEL`, for `umbra resume`, `umbra resume <id>`, `--resume <id>` and `--continue`. A session that recorded no model stops with the error that starts `no model set. Run umbra setup to choose one`.

The model sees the whole history, the images included. The next task arrives the way a follow up task does. The MCP servers turned off in the session are turned off again. The step and cost limits count from the resume. After a resume the fullscreen view shows the earlier prompts, replies and command groups.

Umbra prints one notice when it resumes:

```text
  ↺ resuming session 1796594016574 from /home/you/.umbra/trajectories/1796594016574.traj.json: 3 messages, 1 model calls so far
```

The path names the trajectory file even when only the journal exists. A session that stopped in the middle of a step can have tool calls with no result. Umbra gives each one the result `This action was not run: the session ended before it finished.` and adds `. K tool calls that never ran were given a result` to the notice. The model API refuses a tool call that has no result, so the history could not be sent again without this.

### Copying a session

`--fork` copies the history into a new session with a new id and leaves the old session as it was. The new session records which session it came from. `--at <n>` with `--fork` cuts the copy back to its first n messages, so you can try a different next task from an earlier point:

```bash
umbra --resume 1796594016574 --fork --at 1 "start again from the system prompt"
```

`--fork` without `--resume` or `--continue` stops with `--fork needs --resume or --continue`. `--at` needs `--fork`.

### Errors

```text
no saved session in <folder>. `umbra sessions --all` lists every folder's sessions
no session '<key>'. `umbra sessions --all` lists them, or pass the path of a trajectory file
'<key>' matches N sessions: <up to 5 ids>
<file> has no system message, so it cannot be resumed
```

| Message starts | Cause |
|---|---|
| `no saved session in` | `--continue` found no session in this folder |
| `no session` | No id starts with the key |
| `'<key>' matches` | The key is the start of more than one id and is not a whole id. `N` is the number of sessions that match, and the message lists at most 5 of their ids, so the list can be shorter than `N`. Type more digits |
| `<file> has no system message` | The file is not an Umbra session |

## Exporting a session

`umbra export <id>` writes the session as a trajectory JSON file and prints the path. Without `-o`, the file goes next to the journal as `<id>.traj.json`. `umbra export <id> -o session.json` writes it to the file you name. The id can also be the path of a journal or trajectory file.

## Titles and summaries

The title of a session starts as the first line of its first prompt, cut to 60 characters.

After the first turn, in a terminal, Umbra makes one small request to the session's model for a title of at most six words and a one sentence summary. The request is not part of the conversation. Its cost is added to the session's cost. `sessions.auto_title = false` turns the request off. Umbra skips it for a session that already has a summary, and in a run with no terminal.

A compaction summary replaces the session summary with its first sentence. For a session an editor starts, the title comes from the last text block of the first prompt.

## Editors and the terminal share sessions

A session started in Zed or Unluminous over ACP can be continued with `umbra --resume <id>`, and the other way round.

Umbra does not print a resume command during a session or when it exits. In quiet mode an interrupted run still prints `umbra: interrupted. Resume with: umbra --resume <id>` on standard error, because a script has no other way to learn the id.

## Where to go next

- [Ctrl+C and steering](interrupting.md): stop a run and resume it later.
- [Command line](command-line.md): every command and option, and `umbra session` for a running session.
- [Configuration](configuration.md): the settings this page names.
- [Images](images.md): how images in a session are saved.
