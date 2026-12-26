# Prompt templates

Umbra builds the system prompt, the first message, the result of each command and several other
messages from templates. This page lists each template, when Umbra uses it, the variables it can
use, and how to replace it with your own text.

## Replace the first message

Set `templates.instance` to your own text. The text is the template. It is not a file name.

```text
$ umbra config set templates.instance "Task: {{ task }} (working in {{ cwd }})" --project
templates.instance = Task: {{ task }} (working in {{ cwd }}) in /home/you/project/.umbra/config.toml
```

`umbra prompt` shows what Umbra would send for a task, without calling a model. The first message
now holds the text you set:

```text
$ umbra prompt "fix the bug"
===== user =====
Task: fix the bug (working in /home/you/project)
===== system =====
You are Umbra, a coding agent. You work in the user's project through their terminal or editor: ...
```

`umbra config unset templates.instance` brings the built in message back.

## How a template is written

A template is a [Jinja](https://jinja.palletsprojects.com/) template. `{{ task }}` prints a
variable, and `{% if finish == "reply" %}` ... `{% endif %}` makes a choice. Two rules apply:

- A value in a template setting is the template text. A path to a file is used as that literal
  text, so Umbra does not read the file.
- A variable that does not exist stops the run. A typo such as `{{ taks }}` fails with
  `umbra: template could not be rendered: undefined value: `taks` is undefined (in t:1)`. Test a
  template with `umbra prompt` before a run. A variable that is only sometimes present is checked
  with `is defined`, as in `{% if output.cwd is defined %}`.

`templates.*` in a file written for mini-swe-agent works the same way. [Configuration](configuration.md#mini-swe-agent-yaml-files)
shows which YAML keys map to which setting.

## The templates

Umbra picks the template from `finish` and `action_format`. With `finish = "reply"` (the default),
a reply with no command ends the turn. With `finish = "submit"`, every reply runs a command.

| Setting | Built in files | When Umbra uses it |
|---|---|---|
| `templates.system` | `system.jinja` | At the start of every request, as the system prompt. The built in file branches on `finish`, `action_format`, `bash_tool`, `edit_tool` and `batch_commands` |
| `templates.instance` | `instance_reply.jinja`, `instance_tools.jinja`, `instance_text.jinja` | As the first message of a task. With `finish = "reply"`, the built in text is only `{{ task }}`. With `finish = "submit"`, it is `instance_tools.jinja` for tool calls and `instance_text.jinja` for text mode |
| `templates.observation` | `observation_tools.jinja`, `observation_text.jinja` | As the result of a command that the model sent. `observation_tools.jinja` is used for tool calls and `observation_text.jinja` in text mode |
| `templates.format_error` | `format_error_reply.jinja`, `format_error_tools.jinja`, `format_error_text.jinja` | When a reply cannot be used. With `finish = "reply"` it is `format_error_reply.jinja`. With `finish = "submit"` it is `format_error_tools.jinja` or `format_error_text.jinja` |
| `templates.action_regex` | none | Text mode only. The regex that finds the command in a reply. The built in regex is `(?s)```umbra_bash\s*\n(.*?)\n```` and a regex you set needs one capture group |
| `templates.compact_summary` | `compact_summary.jinja` | When the history is compacted, as the request to the model for a summary. See [Compaction](compaction.md) |
| `templates.compact_resume` | `compact_resume.jinja` | After a compaction, as the message that carries the summary into the shortened history |

The `action_regex` setting does not change how MCP tool calls are found. Umbra uses a fixed regex
for them.

### Templates that cannot be replaced

Three more files are in `src/templates/`. They have no setting, so a config file cannot replace
them. They are the messages that [hooks](hooks.md) add to the conversation.

| File | When Umbra uses it | Variables |
|---|---|---|
| `hook_denied.jinja` | A `pre_tool_use` hook refused a command | `name` (the hook), `reason`, `others` |
| `hook_feedback.jinja` | A hook added text after a command or an event | `items`: each has `name`, `exit_code` and `text` |
| `hook_stop.jinja` | A `stop` hook kept the turn open | `items`: each has `name`, `exit_code` and `text` |

## Variables

Every template receives the variables of its group below.

### The system prompt and the first message

`templates.system` and `templates.instance` receive these.

| Variable | Holds |
|---|---|
| `task` | The text of the task. Empty in `templates.system` |
| `system`, `release`, `version`, `machine`, `node` | The operating system, its release and version, the processor type and the host name |
| `cwd` | The working folder |
| `timeout` | The command timeout in seconds |
| `environment_kind` | `local` or `docker` |
| `output_limit` | The most characters of a command output the model sees |
| `shell`, `umbra_bin`, `persistent_shell` | Local environment only: the shell program, the path of the `umbra` program and whether the shell keeps its state |
| `image` | Docker environment only: the image name |
| `instructions` | The instruction files found. Each has `path`, `source`, `scope` and `content` |
| `skills` | The skills found. Each has `name`, `description`, `path` and `source` |
| `mcp_instructions` | The instructions that MCP servers send. Each has `name` and `instructions` |
| `mcp_tools` | The MCP tools whose definitions are sent. Each has `qualified_name`, `description` and `input_schema` |
| `deferred_tools` | The MCP tools sent by name only |
| `model_name` | The model used |
| `provider_kind` | `anthropic`, `openai` or `replay` |
| `unattended` | True when the run has no terminal to ask in, such as a run with its input piped |
| `n_model_calls`, `model_cost`, `elapsed_seconds` | The run so far |
| `bash_tool` | False when `tools.disabled` names `bash` |
| `action_format`, `finish`, `edit_tool`, `requirement_check`, `batch_commands` | The settings of the same name |

### The result of a command

`templates.observation` receives every variable above with `task` empty, and also these:

| Variable | Holds |
|---|---|
| `output.output` | The text the command printed |
| `output.returncode` | The exit code of the command |
| `output.exception_info` | The reason Umbra could not run the command, if any |
| `output.cwd`, `output.changed`, `output.output_file` | Sometimes present. Test each with `is defined`. They are described in [What a command result holds](configuration.md#what-a-command-result-holds) |

### The format error message

`templates.format_error` receives only these.

| Variable | Holds |
|---|---|
| `error` | What was wrong with the reply |
| `actions` | The commands that Umbra did find |
| `finish_reason` | Why the model stopped |
| `has_tool_calls` | True when the reply had tool calls |

### The compaction messages

`templates.compact_summary` receives the variables of the system prompt with `task` empty, and
`focus`. `focus` is the text after `/compact`, plus any text a `pre_compact` hook added. It is empty
when there is none. `templates.compact_resume` receives the same variables and `summary`, the
text the model wrote.

## A second example: a result with the folder

This template for `templates.observation` prints the exit code and the output, and the folder only
when the shell is in another folder. It uses `is defined` because `output.cwd` is not always
present.

```toml
[templates]
observation = """exit {{ output.returncode }}
{{ output.output }}{% if output.cwd is defined %}
(now in {{ output.cwd }}){% endif %}"""
```

A template that you write replaces the built in one completely, so the model no longer gets the
fields that the built in template prints. Copy a built in file from `src/templates/` in the
repository as the start of your own.
