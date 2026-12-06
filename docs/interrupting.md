# Ctrl+C and steering

This page explains how to stop Umbra while it works, how to give it a comment when you stop it, and how to send it a message without stopping it.

A model sometimes starts down the wrong path, or runs a command that takes too long. You have two ways to change that. Press Ctrl+C to stop the current step and talk to the model. Or type a line while the step runs, and the model reads it before its next call.

## Stopping a run with Ctrl+C

This run asked the model to run the tests. The model started a command that takes 60 seconds. Ctrl+C was pressed after 4 seconds, and the next block is what Umbra printed:

```text
❯ run the tests

● I will run the full test suite.
  $ sleep 60
  ⎿  The user interrupted this command (Ctrl+C) after 4.0 seconds
     exit -1

Interrupted. Type a comment/command (/h for available commands)
>
```

Umbra stopped the command, showed what it had, and asked for a comment. The text you type goes to the model as `Interrupted by user: <your text>`, and the run carries on with everything it had. Typing `only run the cart tests` at the prompt gave this reply:

```text
● Understood. I will run only the cart tests.
```

| Umbra was | What Ctrl+C does |
|---|---|
| Waiting for the model | Stops waiting. A reply streaming from a local server is dropped, which closes the connection, so the server stops generating. Nothing from that reply is kept |
| Running a command | Stops the command and everything it started. The model gets the output so far and `The user interrupted this command (Ctrl+C) after N seconds` |
| Running several commands from one reply | Stops the current command. The commands after it do not run, and the model is told `This action was not executed because the user interrupted the run (Ctrl+C).` |
| Calling an MCP tool | Stops waiting and tells the server the call is cancelled. The server keeps running |
| Asking you to confirm | The commands are not run |
| Waiting for your next task | Ends the run. With `--keep-open`, it asks again. See [Command line](command-line.md) |

Commands and MCP servers run in their own process group, so the key press reaches Umbra and not them. [Where commands run](environment.md#timeouts) explains how Umbra stops a command on each platform.

## The comment prompt

| At the comment prompt | What it does |
|---|---|
| Text, then Enter | Sends the text to the model as `Interrupted by user: <your text>` and carries on |
| Enter alone | Carries on. The model gets `Temporary interruption caught.` |
| `/y`, `/c`, `/u` | Switches to yolo, confirm or human mode, prints `Switched to <mode> mode.`, and carries on. In the mode you are already in, it prints `Already in <mode> mode.` and asks again. See [Modes](modes.md) |
| `/compact`, or `/compact <focus>` | Compacts the history now, then asks again. See [Long sessions and compaction](compaction.md) |
| `/h` | Prints these commands and the current mode, then asks again |
| `/q`, or a second Ctrl+C | Ends the run with exit code 130. The session is saved, and `umbra resume` continues it |

The table describes the inline view. In the fullscreen view the command list opens as you type a `/`, and Enter on `/c`, `/u`, `/q` or `/h` completes the line to the first longer command name that starts with those letters, instead of sending the short command as typed.

An image path in the comment text is attached to the comment. See [Images](images.md).

## When Ctrl+C cannot ask

- Without a terminal on stdin, Ctrl+C ends the run at once with the status `Interrupted` and exit code 130. In quiet mode Umbra then prints `umbra: interrupted. Resume with: umbra --resume <id>` on stderr, because a script has no other way to learn the session id.
- If Umbra stops responding, three presses with no prompt answered in between exit the process with exit code 130 and print `umbra: Ctrl+C pressed 3 times, exiting`.
- In an editor, the editor's stop button cancels the current command or model call in that session only. See [Editors and ACP](acp.md).
- `--keep-open` is for a session that another program types into, such as a task board that sends an agent its comments. An empty line or a Ctrl+C at the task prompt or the follow up prompt asks again instead of ending the run, and a second Ctrl+C at the comment prompt carries on instead of ending it. [Command line](command-line.md) describes the option.

## Steering: typing while Umbra works

A line you type and send with Enter while Umbra works is queued. Before the next model call, Umbra adds the line to the conversation. This run queued `only run the cart tests` while a command ran:

```text
❯ run the tests

● I will run the full test suite.
  $ sleep 4
  ⎿  (no output)

› only run the cart tests

● Understood. I will run only the cart tests.
```

The `›` mark shows the line Umbra picked up. The model received it as the next user message in its history:

```text
The user sent this message while you were working: only run the cart tests
```

The agent sees the message without the run having to finish. A command it is already running is not stopped. An image path in the line is attached, the same as in a task.

To have the line read at once, press Ctrl+C after sending it. The current command or model call stops, and the queued line becomes the comment. The model then receives `Interrupted by user: only run the cart tests`.

### Commands typed while Umbra works

A queued line that starts with `/` is a command and not a message. The commands run like this:

| Command | What happens |
|---|---|
| `/config`, `/mcp`, `/model`, `/mode`, `/effort`, `/skills`, `/help` | Run at once in the fullscreen view. `/model <name>`, `/mode <name>` and `/effort <level>` take effect from the next model call |
| `/compact`, `/hooks`, `/remember`, `/forget`, `/update` | Sent to the agent. They run at its next safe point, before the next model call. `/update` installs when the turn ends |
| `/quit` | Ends the session after the current step |
| `/clear`, `/resume` | Refused with the notice `wait for the agent to finish, or press Ctrl+C, before starting another session` |
| A command file you wrote | Its text is sent to the model as a message |

[Slash commands](slash-commands.md) describes every command and how to write your own.

## Where to go next

- [Modes](modes.md): what the confirm prompt asks and how to refuse a command.
- [Sessions](sessions.md): resume a session you stopped.
- [Command line](command-line.md): `--keep-open`, exit codes and every other option.
