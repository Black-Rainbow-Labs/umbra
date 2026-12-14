# Where commands run

This page explains where Umbra runs the commands the model asks for: a shell on your machine or a Docker container. It also describes the workspace guard, the command timeouts, the limit on how much output the model sees, and the list of changed files that comes back with every command.

Every command runs in an environment. The environment is `local` by default. A run that sets `environment.kind = "docker"` or passes `--docker <image>` uses Docker.

## What the model receives

```text
$ sed -i 's/two/TWO/' notes.txt && echo four >> notes.txt && echo '1' > count.txt && mkdir sub && cd sub && pwd
```

The model receives the result of this command as one JSON object. The result was copied from a run of Umbra 1.3.0 in a folder that held `notes.txt`, with the folder name shortened:

```json
{
  "returncode": 0,
  "output": "/home/you/project/sub\n",
  "cwd": "sub",
  "changed": ["A count.txt", "M notes.txt: 1 line changed, 1 line added at lines 2, 4"]
}
```

| Field | What it says |
|---|---|
| `returncode` | The exit code of the command. `-1` means the command did not run or was stopped |
| `output` | What the command printed. Standard output and standard error arrive as one stream, in the order they were written |
| `cwd` | The folder the shell is in now, as a path from the working directory. Left out when the shell is in the working directory itself. See [The persistent shell](#the-persistent-shell) |
| `changed` | The files the command added, changed or deleted. Left out when nothing changed. See [The change summary](#the-change-summary) |

An output that is too long arrives as `output_head`, `output_tail`, `elided_chars` and a `warning`. See [Output the model sees](#output-the-model-sees).

## Terms used on this page

| Term | Meaning |
|---|---|
| Working directory | The folder Umbra was started in, or the folder `--cwd` names. Commands start here. When the workspace guard is on, it keeps them inside it |
| Environment | The place a command runs: `local` (a shell on this machine) or `docker` (a container) |
| Shell | The program that reads the command text, usually bash |
| Persistent shell | A local shell whose folder and exported variables carry over from one command to the next |
| Workspace guard | The check that refuses a command whose text names a path outside the working directory |
| Container | A Docker container that Umbra starts for one run and removes at the end |

## The local shell

A local command runs in a new shell process. Umbra picks the shell like this:

| Platform | Shell |
|---|---|
| Linux and macOS | `bash -c` |
| Windows | Git Bash, found in this order: `C:\Program Files\Git\bin\bash.exe`, `C:\Program Files (x86)\Git\bin\bash.exe`, then a `bash.exe` on `PATH` |
| Windows with no Git Bash | `cmd /C` |

On Windows, Umbra never uses `C:\Windows\System32\bash.exe`. That program starts bash inside WSL, so a command would run in a Linux file system and not on Windows. Install [Git for Windows](https://gitforwindows.org) so Umbra finds Git Bash.

`environment.shell` replaces the choice. It is a list of the program and its flags, for example `["zsh", "-c"]` or `["bash", "-lc"]`. The list `[]` means the automatic choice.

Each command runs with these properties:

- Standard input is closed, so a command that waits for input ends instead of waiting.
- Standard error is sent to standard output with `exec 2>&1`, so the output keeps the order the command wrote it. A shell that is not bash, sh, zsh or dash gets no `exec 2>&1`, and its standard error is added after its standard output.
- With `environment.command_file = true`, the command text is written to a script file in the system temp folder, the shell runs that file, and Umbra removes the file when the command ends. With `false`, the text is passed after `-c`. Git Bash on Windows cuts a `-c` argument at about 8,170 characters and turns two backslashes in a row into one, so a long heredoc or `a\\|b` arrives changed. The script file avoids both.
- The command gets the variables in `[environment.env]`, plus `UMBRA_CONTROL_DIR`, `UMBRA_SESSION_ID` and `UMBRA_BIN`. The last three let the model change its own session with `umbra session`. See [Command line](command-line.md).
- The command and everything it starts run in their own process group. A Ctrl+C typed in the terminal reaches Umbra and not the command.

The default `[environment.env]` turns off programs that wait for a person:

```toml
[environment.env]
PAGER = "cat"
MANPAGER = "cat"
GIT_PAGER = "cat"
LESS = "-R"
PIP_PROGRESS_BAR = "off"
TQDM_DISABLE = "1"
```

A line of output that is not valid UTF-8 is decoded as UTF-8 with a replacement character for each bad byte. With `environment.output_code_page = true` on Windows, such a line is decoded with the system's ANSI code page instead, which is 1252 on an English system. Python on Windows writes to a pipe in that code page, so with `false` a script that prints `é` shows U+FFFD to the model. A line that is valid UTF-8 is never changed, and other systems always decode as UTF-8.

## The persistent shell

With `environment.persistent_shell = true`, the default, each command starts in the folder and with the exported variables the previous command ended with. A `cd` in one command still applies in the next.

The model asks for `cd src` in one reply and `pwd` in the next. The second command runs in `src`, and both results carry `"cwd": "src"`. The result of `pwd` was copied from a run of Umbra 1.3.0, with the folder name shortened:

```json
{
  "returncode": 0,
  "output": "/home/you/project/src\n",
  "cwd": "src"
}
```

How it works: Umbra wraps each command so that it first reads a state file in the system temp folder and, when the command ends, writes the shell's folder and `export -p` output back to the file. Umbra removes the state file when the session ends. A command that calls `exit` itself saves nothing, so the next command starts where this one started. A variable that is not exported is not saved.

The persistent shell works only with bash, sh, zsh and dash. It is off in `cmd /C` and in Docker. With `persistent_shell = false`, every command starts in the working directory with no saved variables.

`environment.show_cwd = true`, the default, adds the `cwd` field to a result when the shell ends in a folder below the working directory. The field holds the folder as a path from the working directory, such as `"cwd": "notes"`. At the working directory itself the field is left out.

With a Claude model, a command that moves the shell to a different folder also ends its output with a sentence that gives the full path:

```text
[The shell is now in /c/work/notes, not the working directory. Later commands start there, and relative paths in them are relative to it.]
```

When the shell returns to the working directory, the sentence reads `[The shell is back in the working directory, <folder>.]`. The `cwd` field is kept in the session journal, so a resumed session sends the same text.

## Running commands in Docker

```bash
umbra --docker python:3.12 -y "write a script that prints the Python version, and run it"
```

Umbra starts one container for the run with `docker run -d --name umbra-<hex> -w <folder> <run_args> <image> sleep 2h`. It runs each command in that container with `docker exec -w <folder> <container> bash -lc`, and it removes the container with `docker rm -f` when the run ends. The folder is `environment.cwd`, or `/` when that is empty.

The container runs `sleep 2h`, so it stops two hours after it starts.

Umbra does not mount your project into the container. Commands run in the image's own file system. To work on a checkout, mount it with `run_args` and point `environment.cwd` at the mount:

```toml
[environment]
kind = "docker"
image = "python:3.12"
run_args = ["--rm", "-v", "/home/me/shop:/work"]
cwd = "/work"
```

| Setting | Default | What it does |
|---|---|---|
| `environment.kind` | `local` | `docker` runs every command in a container |
| `environment.image` | empty | The image, the same as `--docker <image>`. A `docker` run with no image stops with `environment.image must be set for the docker environment` |
| `environment.cwd` | empty | The folder commands run in inside the container. Empty means `/` |
| `environment.run_args` | `["--rm"]` | Extra arguments for `docker run`, placed before the image |
| `environment.forward_env` | `[]` | Names of host environment variables. Each one that is set is copied into the container with `docker exec -e` |
| `environment.docker_executable` | `docker` | The program Umbra runs for `run`, `exec` and `rm`. A name that does not exist stops the run with `could not run docker` |
| `environment.shell` | bash with `-lc` | When set, this program and its flags run each command inside the container |
| `environment.env` | the table above | Each pair is passed to every command with `docker exec -e` |

When Docker runs the commands, these parts of the local environment do not apply:

- The workspace guard is off. It applies only when commands run on this machine.
- The persistent shell is off. Each `docker exec` starts a new shell.
- The change summary, the `cwd` field and the script file for each command are off.
- The `timeout` argument of the `bash` tool is not used. Every command gets `environment.timeout` seconds. A command that passes it gets the [timeout message](#timeouts), which still suggests a larger `timeout` argument.

`exec 2>&1` is added to each command, so standard output and standard error arrive as one stream.

## The workspace guard

```text
$ cat ~/notes.txt
Not run. `~/notes.txt` is outside the working directory `/home/you/project`. Work only inside the working directory. If something you need is not there, say so in your reply and stop looking for it elsewhere.
```

Before a local shell command runs, Umbra reads the command's text and looks for paths. A path outside the allowed folders makes Umbra refuse the command. The model receives the message above as the command's output with return code `-1`, and the command does not run. The guard is off by default. When `environment.workspace_guard` is `block` or `ask`, the guard applies in every mode, including human mode. [Common questions and troubleshooting](troubleshooting.md) shows what to do when it refuses a command you want to run.

The guard reads the text of the command. A command that builds a path while it runs gets past it. The guard keeps the model from searching your disk. It is not a sandbox.

`environment.workspace_guard` has three values:

| Value | What happens to a command that names an outside path |
|---|---|
| `block` | The command does not run, and the model gets the message above |
| `ask` | In confirm mode with a terminal, Umbra asks whether to run the command. `y` or `yes` runs it and anything else refuses it. In yolo mode, refuse mode, human mode, or without a terminal, the command is refused |
| `off` | The default. Every command runs. No check is made |

The question that `ask` shows has this form:

```text
The command names `~/notes.txt`, outside the working directory `/home/you/project`. Run it? [y/N]:
```

### What counts as a path

- A word that starts with `/`, `~`, `$HOME`, `${HOME}`, `%USERPROFILE%`, or a drive letter and a colon such as `C:`.
- A plain word with a `..` part, such as `../other`. Umbra follows each `cd` in the command, so `cd src && cat ../../x` is checked against the folder the `cd` reached.
- The part after `=` in a word such as `--out=/c/x`.
- On Windows, Git Bash forms are turned into Windows paths. `/c/x` is `C:/x`, `/tmp` is the temp folder, and any other `/x` is inside the Git folder.
- A word that starts with `/` and names a folder that does not exist, such as the pattern `/foo/`, is not a path.
- The bare `/` is always outside.
- Inside a quoted script, only absolute paths count. Heredoc bodies, the text a command writes into a file, are skipped.

### What is allowed

- The working directory.
- The system temp folder and `~/.umbra`.
- The program folders. On Windows: `C:/Program Files`, `C:/Program Files (x86)`, `C:/Windows` and the Git folder. On Linux and macOS: `/dev`, `/usr`, `/bin`, `/sbin`, `/etc`, `/opt`, `/proc`, `/lib`, `/Library`, `/System` and `/Applications`.
- The folders on `PATH`.
- The folders in `environment.allowed_paths`, such as `["~/shared/data"]`. A leading `~` or `$HOME` is expanded.
- Any path you typed in a task or a follow up task.

### After a command

When the persistent shell ends a command in a folder outside the allowed folders, Umbra moves the shell back to the working directory and adds this line to the output:

```text
[umbra: the shell's working directory `/srv/data` was outside the working directory, so it was moved back to `/home/you/project`]
```

The guard checks shell commands. It does not check the paths an MCP tool or the built in edit tool is given.

## Timeouts

| Setting | Default | What it does |
|---|---|---|
| `environment.timeout` | 120 | Seconds a command may run. The command and everything it started are stopped when the time passes |
| `environment.max_timeout` | 600 | The most seconds the model may ask for one command with the `timeout` argument of the `bash` tool |

When a command passes its timeout, the model gets the output so far and this message, with the numbers filled in. The timeout in this example was 2 seconds:

```text
Command 'sleep 30' timed out after 2 seconds and was stopped; any output it printed is above. If it needs longer, run it again with a larger timeout argument (up to 600 seconds). For something longer than that, start it in the background with its output in a file, for example `nohup <command> > run.log 2>&1 &`, and check the file. If it was waiting for input, pass the flag that makes it run without asking.
```

The same stop happens when you press Ctrl+C. See [Ctrl+C and steering](interrupting.md). On Linux and macOS Umbra stops the command's process group. On Windows each command runs in a job object, and Umbra ends the job and then runs `taskkill /F /T`. The job is needed because Git Bash starts a program such as `sleep.exe` outside bash's own process tree.

## Output the model sees

`environment.output_limit_chars` is the most characters of one command's output the model sees. Unset, it is 20,000 for the Anthropic provider and 10,000 for every other provider. A longer output is cut to half from the start and half from the end:

```json
{
  "returncode": 0,
  "output_head": "1\n2\n3\n4\n5\n...",
  "output_tail": "...4998\n4999\n5000\n",
  "elided_chars": 13893,
  "warning": "Output too long."
}
```

This result is from `seq 1 5000` with the default limit for a provider other than Anthropic. The two parts are shortened here. `elided_chars` is the number of characters left out between the two parts. At 20,000 or more, the system prompt asks the model to read a file of under about 500 lines whole with `cat` and a longer file in parts of a few hundred lines. Umbra itself keeps at most 1 MB from each end of every output. The trajectory file keeps the whole text that Umbra kept.

## The change summary

```json
{
  "returncode": 0,
  "output": "łółewa\n",
  "changed": ["M words.txt: 1 line changed at line 1; the file's bytes have new text \"łół\" (U+0142 U+00F3 U+0142), which appears nowhere in the task, the file before or any output so far"]
}
```

With `environment.change_summary = true`, the default, a local command's result lists the files the command changed in the working directory. Before the first command, Umbra reads the size and modified time of every file, and the content of each file up to 256 KB, 32 MB in all. After each command it reads them again and compares. The list is kept in the session journal.

Each entry in `changed` has one of three forms:

| Entry | Meaning |
|---|---|
| `A path` | A new file |
| `D path` | A deleted file |
| `M path: ...` | A changed file, with how many lines changed, were added or were removed, and at which line numbers |

The rules for the list:

- Lines are compared without their line endings, so a change of line endings is listed on its own, for example `line endings LF -> CRLF on 1743 lines`. A byte order mark or a final newline that was added or removed is listed too.
- The line numbers name the first five runs of lines, such as `at lines 9, 42-44, 75`, then `and N more` for the lines in the later runs.
- At most 8 files are listed, then `and N more`.
- A file over 256 KB, a binary file (a zero byte in the first 8,000), and a file past the 32 MB total are listed as `M path` with no counts.
- The folders `.git`, `node_modules`, `target`, `.venv` and `__pycache__` are not read.
- A working directory with more than 5,000 files turns the list off for the session.
- The field is left out when nothing changed.

Two settings refine the list:

| Setting | Default | What it does |
|---|---|---|
| `environment.unseen_text_check` | true | When a command adds a run of non ASCII characters to a changed file, and the run is not in the file before, in any message you sent, or in any command output so far, the file's entry names the run and its code points. It also names the closest text in your messages when one shares at least half of its characters. At most five runs are named for a file. This lets the model check a character it typed against your request |
| `environment.change_summary_skip_appends` | true | The list leaves out a file when the command contains `>>` and the file's name, and the command only added whole lines at the end of the file. `echo step 20 >> log.txt` then adds no entry. An entry that names new non ASCII text is always kept |

When a command adds test definitions to a changed code file, Umbra also remembers their names for the finish check. See [How it works](how-it-works.md).

## Every setting on this page

| Setting | Default | Section |
|---|---|---|
| `environment.kind` | `local` | [Running commands in Docker](#running-commands-in-docker) |
| `environment.cwd` | empty | [Running commands in Docker](#running-commands-in-docker). For a local run, empty means the working directory |
| `environment.shell` | empty | [The local shell](#the-local-shell) |
| `environment.env` | pagers off | [The local shell](#the-local-shell) |
| `environment.command_file` | true | [The local shell](#the-local-shell) |
| `environment.output_code_page` | false | [The local shell](#the-local-shell) |
| `environment.persistent_shell` | true | [The persistent shell](#the-persistent-shell) |
| `environment.show_cwd` | true | [The persistent shell](#the-persistent-shell) |
| `environment.image`, `environment.run_args`, `environment.forward_env`, `environment.docker_executable` | see the table | [Running commands in Docker](#running-commands-in-docker) |
| `environment.workspace_guard` | `off` | [The workspace guard](#the-workspace-guard) |
| `environment.allowed_paths` | empty | [The workspace guard](#the-workspace-guard) |
| `environment.timeout` | 120 | [Timeouts](#timeouts) |
| `environment.max_timeout` | 600 | [Timeouts](#timeouts) |
| `environment.output_limit_chars` | unset | [Output the model sees](#output-the-model-sees) |
| `environment.change_summary` | true | [The change summary](#the-change-summary) |
| `environment.unseen_text_check` | true | [The change summary](#the-change-summary) |
| `environment.change_summary_skip_appends` | true | [The change summary](#the-change-summary) |

The [Configuration](configuration.md) page lists every setting with its section and file.

## Where to go next

- [Modes](modes.md): when Umbra asks before it runs a command, and the step and cost limits.
- [Ctrl+C and steering](interrupting.md): stopping a command that is running.
- [Configuration](configuration.md): where the `[environment]` table goes and how files combine.
