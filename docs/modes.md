# Modes: confirm, yolo and human

This page explains the three modes, plan mode, how to refuse a command, which commands can run
without asking, and how to run every command in a Docker container.

| Mode | Flag | What happens |
|---|---|---|
| Confirm | the default | Umbra shows each command and waits. Press Enter to run it, or type a reason to refuse it. The reason is sent to the model. |
| Yolo | `-y` or `--yolo` | Commands run without asking. Use it in a container (`--docker <image>`) or a checkout you can throw away. |
| Human | `--mode human` | You type the commands. The model sees them when you switch back with `/c` or `/y`. |

`mode = "yolo"` in `~/.umbra/config.toml` sets the mode every session starts in.

In every mode, a command whose text names a path outside the working directory is not run on this
machine, and the model gets this message instead of the output:

```
Not run. `~` is outside the working directory `C:/Users/jason/AppData/Local/Temp/app`. Work only inside the working directory. If something you need is not there, say so in your reply and stop looking for it elsewhere.
```

A path you typed in a message is allowed. `environment.workspace_guard = "ask"` asks you first in
confirm mode, and `"off"` turns the check off. See
[Configuration](configuration.md#settings). The check reads the command's text, so it is not a
sandbox.

## Confirm mode

```text
$ cat cart.py
Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not:
```

The command waits on the input line. What you type decides what happens:

| You type | What happens |
|---|---|
| Enter | The command runs in the session's shell, and the model gets its output |
| A reason, then Enter | The command does not run. The model is told it was refused, with your reason, and tries again |
| `/y` | Switches to yolo mode and runs this command |
| `/u` | Switches to human mode, so you type the commands |
| `/h` | Shows the help for these short commands |
| Ctrl+C | The command does not run. Umbra asks for a comment. See [Sessions, Ctrl+C and images](sessions.md#ctrlc) |

A reply that asks for several commands asks once for all of them.

## Commands that run without asking

`whitelist_actions` is a list of regular expressions matched at the start of a command. A command
that matches runs without asking in confirm mode.

```toml
whitelist_actions = ["ls", "cat ", "git (status|diff|log)", "python -m pytest"]
```

A reply runs without asking only when every command in it matches. In an editor, **Always allow**
on a permission request adds the program for the rest of that session. See
[Editors and ACP](acp.md#what-a-turn-looks-like-to-the-editor).

## Yolo mode

```bash
umbra -y "run the tests and fix what fails"
```

Every command runs as soon as the model asks for it. The command is still shown in the transcript
with its output, and Ctrl+C still stops it.

Without a terminal on stdin, as in a script or a pipe, Umbra refuses to start in confirm mode, so it
never waits for an answer nobody can give:

```text
umbra: stdin is not a terminal, so Umbra cannot ask before running commands. Pass --yolo to run without asking
```

## Human mode

In human mode the input line takes shell commands. Each one runs the way a model's command would,
and its output joins the conversation. `/c` gives control back to the model in confirm mode, and
`/y` gives it back in yolo mode. The model then sees every command you ran and its output.

## Plan mode

```bash
umbra --plan "add rate limiting to the login route"
```

Plan mode makes Umbra write a plan before it changes anything. Umbra sends the model a message that
asks it to plan. The model reads files, searches and runs tests or builds, changes nothing, and
replies with the plan and no command. You read the plan, approve it or correct it, and then Umbra
carries it out.

| How to start | What happens |
|---|---|
| `umbra --plan "<request>"` | Umbra plans the request first. With no terminal on stdin, the plan approves itself once it is saved, and the work follows in the same run |
| `umbra --plan-only "<request>"` | Umbra plans the request and stops after it saves the plan. `--plan-only` conflicts with `--plan` |
| `/plan <request>` | Typed at the prompt, on the first task or between turns, plans that request |
| `umbra --resume <id> "<message>"` after `--plan-only` | The message approves the saved plan, and Umbra carries it out with that message as the approval |
| `umbra --resume <id> --plan "<message>"` | The message is a new request, and Umbra plans again |

### What the model may do while planning

`plan.guard` sets what Umbra does while a session is planning.

| `plan.guard` | What happens |
|---|---|
| `"enforce"`, the default | Umbra refuses the `edit` tool and every command that writes. The model gets a result that starts with `Refused while planning.` and then names the command and says to put the change in the plan |
| `"prompt"` | Only the message to the model asks it not to change files. Umbra runs every command it would run outside plan mode |

Reading files, searching, and running tests or builds are allowed. With `"enforce"`, these commands
are refused:

| Kind of command | Examples |
|---|---|
| Output redirected into a file | `echo x > notes.txt`. A redirection to `/dev/null`, to `NUL` or to another descriptor such as `2>&1` is allowed |
| Commands that change files | `cp`, `mv`, `rm`, `rmdir`, `mkdir`, `touch`, `truncate`, `chmod`, `chown`, `ln`, `install`, `dd`, `patch`, `rsync`, and the PowerShell and Windows equivalents such as `Remove-Item`, `Set-Content`, `New-Item`, `del` and `copy` |
| `tee` with a file name | `tee out.txt` |
| In place edits | `sed -i`, `perl -i` |
| Deleting with `find` | `find . -name "*.tmp" -delete` |
| Formatters that write | A command with `--write` or `--fix` |
| `git` commands that change the tree, the index or the history | `git add`, `git commit`, `git checkout`, `git reset`, `git stash`, `git merge`, `git pull`, `git clean` and similar |
| Package installs | `npm install`, `pnpm add`, `yarn add`, `pip install`, `cargo add`, `cargo install`, `cargo fmt`, `go get`, `gem install` and similar |
| Scripts that open a file for writing | Script text such as `writeFileSync`, `.write_text(`, `shutil.` or `fs::write` |

The check reads the text of the command, so a command that builds its own write at run time can
pass it. When a command that was allowed still changed files, Umbra adds a note to the result that
names the files. Umbra does not restore them.

### The plan

A reply with no command ends planning. That reply is the plan. Umbra saves it in the session and in
a plan file beside the session file. The plan file has the session file's name with `.plan.md` in
place of its extension. Umbra prints `plan saved to <file>`.

### Approving a plan

At a terminal, Umbra shows this notice when the plan is ready:

```text
The plan is ready. /plan approve carries it out. /plan approve clear carries it out in a new context that holds only the request and the plan. A message revises it. /plan cancel leaves plan mode. /plan edit names the plan file; an edited file is the plan that gets approved.
```

| You type | What happens |
|---|---|
| `/plan approve` | Umbra carries out the plan in the same conversation |
| `/plan approve clear` | Umbra carries out the plan in a new context that holds only the system prompt, the request and the plan |
| Any other message | Umbra treats the message as a correction, returns to planning, and asks the model for the whole revised plan |
| `/plan cancel` | Umbra leaves plan mode. The next message is done without a plan |
| `/plan edit` | Umbra names the plan file. When you change that file, the edited text is the plan that gets approved |
| `/plan` | Umbra shows the saved plan |

Every approval sends the model this note after the approving message: "Where this message or the
project's documents differ from your plan, follow them, not the plan. This approval settles every
question the plan left open: where this message does not answer one, follow the request's wording,
or else your plan's default, and do the work. Before you change a file, read again the code and
documents the step depends on. When you finish, leave no backup copies or helper files in the project."

While Umbra is planning, the header shows `planning` after the mode, for example `confirm · planning`.
While the agent is working, `/plan` alone shows the plan, and the other forms of `/plan` say to wait.
See [The terminal view](terminal.md#commands-that-start-with-).

### Settings and the default behavior

The `[plan]` table in [Configuration](configuration.md#settings) sets the guard, whether
Umbra tracks the steps while it works, how often it reminds the model of the plan, and what a plain
approval does. With the defaults and no plan started, the request Umbra sends to the model is the
same as in earlier releases.

In an editor, `plan` is a third choice in the mode picker. See
[Editors and ACP](acp.md#plan-mode-in-an-editor).

## Switching mode during a session

| How | Where |
|---|---|
| `/mode`, or `/mode confirm`, `/mode yolo`, `/mode human` | The input line of the fullscreen view |
| `/y`, `/u`, `/c` | The confirm prompt, the human prompt and the Ctrl+C comment prompt |
| `umbra session mode yolo` | A command the agent runs, or another terminal with `--session <id>`. See [Command line](command-line.md#umbra-session) |
| The editor's mode picker | ACP offers `confirm`, `yolo` and `plan` |

The header's `mode` row always shows the current mode.

## Running commands in Docker

```bash
umbra --docker python:3.12 -y "write a script that prints the Python version, and run it"
```

Umbra starts one container with `docker run -d <image> sleep 2h`, runs each command in it with
`docker exec -w <folder> <container> bash -lc`, and removes the container at the end of the run.

Umbra does not mount your project into the container. The commands run in the image's own file
system, in `/` unless `environment.cwd` names another folder. To work on a checkout, mount it with
`run_args` and point `environment.cwd` at the mount:

```toml
[environment]
kind = "docker"
image = "python:3.12"
run_args = ["--rm", "-v", "/home/me/shop:/work"]
cwd = "/work"
```

| Setting | What it does |
|---|---|
| `environment.kind = "docker"` | Use Docker for every session |
| `environment.image` | The image, the same as `--docker <image>` |
| `environment.cwd` | The folder the commands run in inside the container. Empty means `/` |
| `environment.run_args` | Extra arguments for `docker run`, `["--rm"]` by default |
| `environment.forward_env` | Host environment variables copied into the container |

## Limits

Every run has limits, and each one ends the turn when it is reached. 0 means no limit.

| Setting | Flag | Default |
|---|---|---|
| `step_limit` | `--step-limit <n>` | 0 |
| `cost_limit` | `-l <dollars>` | 0 |
| `wall_time_limit_seconds` | none | 0 |
| `environment.timeout` | none | 120 seconds for one command. The model can ask for more, up to `environment.max_timeout`, 600 seconds |

In a terminal, Umbra asks whether to raise the cost limit when a run reaches it.
