# Plan mode

This page explains how to make Umbra write a plan before it changes any file, how to approve or
correct the plan, and what Umbra refuses while it plans.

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

## What the model may do while planning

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

## The plan

A reply with no command ends planning. That reply is the plan. Umbra saves it in the session and in
a plan file beside the session file. The plan file has the session file's name with `.plan.md` in
place of its extension. Umbra prints `plan saved to <file>`.

## Approving a plan

At a terminal, Umbra shows this notice when the plan is ready:

```text
The plan is ready. /plan approve carries it out. A message revises it. /plan cancel leaves plan mode. /plan edit names the plan file; an edited file is the plan that gets approved.
```

| You type | What happens |
|---|---|
| `/plan approve` | Umbra carries out the plan in the same conversation |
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
See [The terminal view](slash-commands.md).

## Settings and the default behavior

The `[plan]` table in [Configuration](configuration.md#plan) sets the guard. After a
compaction, Umbra sends the plan again so the shorter context keeps it. With the defaults and no
plan started, the request Umbra sends to the model is the same as in earlier releases.

In an editor, `plan` is a fourth choice in the mode picker. See
[Editors and ACP](acp.md#plan-mode-in-an-editor).
## What plan mode costs

These numbers come from 24 planning tasks at 10 runs each. With plan mode, no run changed a file
before the plan was approved. Umbra without a plan had changed 7.5 files on average by its first
reply.

| Model | Tasks passed with a plan | Tasks passed without a plan | Model requests per passed task with a plan | Without a plan |
|---|---|---|---|---|
| Local Qwen 27B | 66.7% | 65.0% | 54.5 | 49.5 |
| Claude Haiku 5.5 | 85.4% | 90.4% | 25.2 | 19.3 |

## Related pages

- [Modes](modes.md) explains confirm, yolo, human and refuse mode.
- [Slash commands](slash-commands.md) lists `/plan` with the other commands.
- [Command line](command-line.md) lists `--plan` and `--plan-only`.
- [Editors and ACP](acp.md#plan-mode-in-an-editor) describes the plan mode of an editor.
- [Configuration](configuration.md#plan) lists `plan.guard`.
