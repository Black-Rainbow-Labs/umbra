# Skills

A skill is a folder of instructions that Umbra's model reads when a task matches it. This page shows
how to write a skill, where to put it, how the model finds and uses it, and how to check that Umbra
found it. Skills are the same folders Claude Code, Codex, Gemini CLI, opencode and Copilot use, so a
skill you already have works in Umbra.

## A first skill

This skill writes release notes. It is a folder named `release-notes` with a `SKILL.md` file and two
more files the instructions use. It lives in the project's `.claude/skills` folder.

```text
shop/.claude/skills/release-notes/
    SKILL.md
    scripts/commits.sh
    reference/format.md
```

`SKILL.md`:

```markdown
---
name: release-notes
description: Write release notes from the git log. Use when asked for release notes or a changelog.
when_to_use: The person names a version, a tag or a date range.
---
# Release notes

1. Find the last tag with `git describe --tags --abbrev=0`.
2. Run `bash scripts/commits.sh <last tag>` to list the commits since that tag.
3. Group the commits under Added, Changed and Fixed. Skip commits that only change tests.
4. Write the notes in the format of `reference/format.md`.
5. Print the notes. Do not edit `CHANGELOG.md` unless the person asks.
```

`scripts/commits.sh`:

```sh
#!/bin/sh
# Lists the commits since a tag, one line each.
git log --oneline --no-merges "$1"..HEAD
```

`reference/format.md`:

```markdown
# Release notes format

One heading with the version and the date, then the groups Added, Changed and Fixed. One line for each change.
```

Check that Umbra found it:

```text
$ umbra skills
2 skills

release-notes                claude         Project
    Write release notes from the git log. Use when asked for release notes or a changelog. The person names a vers...
    /home/you/dev/shop/.claude/skills/release-notes/SKILL.md
commit-message               claude         User
    Write a commit message in the style of this person. Use before every git commit.
    /home/you/.claude/skills/commit-message/SKILL.md
```

The second skill, `commit-message`, is a personal skill in `~/.claude/skills`. Then start Umbra and ask
for release notes in your own words, or run the skill by name:

```bash
umbra /release-notes v2.1.0
```

## What a skill is

A skill has two parts. The first is a short description that tells the model what the skill is for.
Umbra puts the description of every skill in the system prompt. The second is the body of `SKILL.md`,
plus any scripts and reference files beside it. The model reads the body only when a task needs it.
This keeps the prompt small: a hundred skills cost one line each, and only the skills a task uses
cost more.

## The SKILL.md file

`SKILL.md` starts with frontmatter, a block between two `---` lines. The rest of the file is the
instructions in Markdown. Umbra reads four frontmatter fields.

| Field | What Umbra does with it |
|---|---|
| `name` | The name of the skill. You type it after `/`, and the model sees it in the skill list. When `name` is missing or empty, Umbra uses the name of the folder. |
| `description` | What the skill is for and when to use it. The model decides from this line whether a task matches. A skill with no `description` is left out. |
| `when_to_use` | More text for the model about when to use the skill. Umbra adds it to the description after a space. |
| `disable-model-invocation` | When it is `true`, Umbra leaves the skill out completely. The model does not see it, and you cannot run it with `/name`. |

Umbra ignores every other field, such as `allowed-tools`, `model` or `argument-hint` from Claude Code.
The model still sees the whole file, frontmatter included, when it reads `SKILL.md` itself.

`disable-model-invocation: true` means something different in Claude Code, where the person can still
start the skill. In Umbra the skill is not loaded at all. To keep a skill you do not want offered
to the model, leave its folder out of the search folders or list its name in `skills.disabled`.

Write the `name` with lowercase letters, digits and hyphens. A name that holds a space cannot be
typed after `/`.

Write the `description` for the model. Say what the skill does, then when to use it. Umbra cuts a
description at 1,024 characters and ends it with `...`. The cut applies to the description and
`when_to_use` together.

If the frontmatter is not valid YAML, Umbra reads it as plain `key: value` lines, because many hand
written files are not strict YAML.

## Where to put a skill

A skill is a folder that holds a file named exactly `SKILL.md`. Put the folder inside a skills folder:
`<skills folder>/<skill name>/SKILL.md`.

| To make a skill available | Put the folder in |
|---|---|
| In one project, for everyone who uses it | `<project>/.umbra/skills` or `<project>/.claude/skills`. The other tools' folders also work: `.agents/skills`, `.codex/skills`, `.gemini/skills`, `.opencode/skills`, `.github/skills`, `.windsurf/skills`. |
| In every project, for you | `~/.umbra/skills`, `~/.agents/skills` or `~/.claude/skills` |
| From a folder you choose | A folder listed in `skills.extra_paths` in a config file |

Umbra also reads the skills of installed Claude Code plugins and the skills folders of the other
tools in your home folder. [Where files are found](discovery.md#where-skills-are-searched) lists every
folder in the order Umbra searches them.

A few rules about the folder:

- Umbra looks up to three folders deep under a skills folder. A skill can sit in a group folder such
  as `~/.claude/skills/synced/<id>/<skill name>/SKILL.md`.
- A folder that holds a `SKILL.md` is a skill and is not searched further. A skill inside another
  skill's folder is never found.
- A `SKILL.md` placed directly in the skills folder is not found. It must be in its own folder.
- Hidden folders and `node_modules` are skipped.
- In a project, Umbra searches the working folder and every folder above it up to the project root.
  A skill in a subfolder of a repository applies when you work in that subfolder.

Scripts, templates and reference files go in the skill's folder next to `SKILL.md`. The prompt tells
the model that a path written inside `SKILL.md` is relative to the folder that holds the file.

## How the model uses a skill

At the start of a run, Umbra adds a `<skills>` block to the system prompt. It lists the name,
description and path of every skill. `umbra prompt "fix the bug"` prints the system prompt, and this
is the block for the example project:

```text
<skills>
Skills are folders of instructions, scripts and reference files for particular kinds of tasks. When the task matches a skill's description, read that skill's SKILL.md before you start, with a command such as `cat "<path>"`, and follow it. Paths inside a SKILL.md are relative to the folder that holds it.

- release-notes: Write release notes from the git log. Use when asked for release notes or a changelog. The person names a version, a tag or a date range.
  path: /home/you/dev/shop/.claude/skills/release-notes/SKILL.md
- commit-message: Write a commit message in the style of this person. Use before every git commit.
  path: /home/you/.claude/skills/commit-message/SKILL.md
</skills>
```

When a task matches a skill, the model reads the file with `cat` and follows it. Reading the file is an ordinary command. In confirm mode it asks for approval
like any other command, unless `whitelist_actions` allows it. When a session is compacted, Umbra
keeps the output of a command that reads a `SKILL.md`, because the model needs the instructions for
the rest of the task.

### Running a skill yourself

To use a skill without waiting for the model to pick it, start the task with `/` and its name. The
words after the name are the arguments. `umbra prompt "/release-notes v2.1.0"` prints what the model
receives. The first message of the task becomes:

```text
===== user =====
Use the release-notes skill. Its folder is /home/you/dev/shop/.claude/skills/release-notes. Its SKILL.md says:

# Release notes

1. Find the last tag with `git describe --tags --abbrev=0`.
2. Run `bash scripts/commits.sh <last tag>` to list the commits since that tag.
3. Group the commits under Added, Changed and Fixed. Skip commits that only change tests.
4. Write the notes in the format of `reference/format.md`.
5. Print the notes. Do not edit `CHANGELOG.md` unless the person asks.

ARGUMENTS: v2.1.0
```

The message names the skill and its folder, gives the body without the frontmatter, and ends with
`ARGUMENTS:` and the text you typed. The `ARGUMENTS:` line is always there, empty when you typed no
arguments. The same expansion works at the command line (`umbra /release-notes v2.1.0`), at the
prompt of a terminal session and in an editor over the Agent Client Protocol (see
[Editors and ACP](acp.md)). An editor lists each skill in its command
list with the hint `what to do`.

## What happens to a skill with no description

Umbra leaves out a skill that has no `description`. The model does not see it, `umbra skills` does
not list it, and `/name` does not run it. This is the most common reason a new skill is missing.

A second project, `/home/you/dev/clash`, has a skill named `wip` in `.claude/skills/wip/SKILL.md`. Its
frontmatter has only a `name`. `umbra skills --cwd /home/you/dev/clash` does not list it:

```text
$ umbra skills
2 skills

release-notes                agents         Project
    Release notes from the .agents folder.
    /home/you/dev/clash/.agents/skills/release-notes/SKILL.md
commit-message               claude         User
    Write a commit message in the style of this person. Use before every git commit.
    /home/you/.claude/skills/commit-message/SKILL.md
```

The listing shows one `release-notes` skill because the `clash` project has two skills with that
name. [Name clashes](#name-clashes) explains which one wins. Add a line such as
`description: Notes for a skill that is not finished.` to the frontmatter of `wip` to bring it back.

## Picking a skill with /skills

In the fullscreen view, `/skills` opens a picker. Its title is `Skills · <count>`. Each row has the skill
name and the first line of its description. Type to filter the list. Enter closes the picker and
puts `/<skill name> ` in the input line, so you can type the arguments and press Enter. The header
shows how many skills Umbra found on its `skills` row. [The terminal view](terminal.md) describes
the pickers.

The picker leaves out a skill whose name is also the name of a command file or a built in command,
because `/name` runs the command and not the skill.

## Checking that Umbra found a skill

| Command | What it shows |
|---|---|
| `umbra skills` | Every skill Umbra found, with the tool whose folder it came from (`claude`, `agents`, `umbra` and so on), `User` or `Project`, the first line of the description and the path |
| `umbra skills --json` | The same as JSON, with the whole description |
| `umbra skills --cwd <folder>` | The skills Umbra finds when it works in another folder |
| `umbra prompt "<task>"` | The system prompt with the `<skills>` block, as the model sees it |

The skills are listed in the order Umbra searched, so the first skill listed is the one that wins
when two have the same name. If a skill is missing, check these in order:

1. The file is named `SKILL.md`, in capitals, inside its own folder.
2. The frontmatter starts on the first line with `---` and has a `description`.
3. `disable-model-invocation` is not `true`, and the name is not in `skills.disabled`.
4. The folder is in the search order, and `--no-source` and `[sources]` have not turned its tool off.
5. The skills folder is under the working folder or above it. A skill in a sibling folder is not found.

## Name clashes

- **Two skills with the same name.** Umbra uses the first one it finds and ignores the others. The
  search order puts `skills.extra_paths` first, then the project's folders nearest the working folder,
  then your personal folders. A project skill overrides a personal skill of the same name. The `clash`
  project has both `.agents/skills/release-notes` and `.claude/skills/release-notes`. The listing
  above shows the `.agents` one, because `.agents/skills` is searched before `.claude/skills` in
  each folder.
- **A skill and a command file with the same name.** `/name` runs the command file. The model still
  sees the skill in its list.
- **A skill and a built in command with the same name**, such as a skill named `model`. The built in
  command wins in the terminal. Choose another name.

## Settings and options

| To do this | Use |
|---|---|
| Turn all skills off for one run | `--no-skills` |
| Turn all skills off for every run | `skills.enabled = false` |
| Leave one skill out by name | `skills.disabled = ["release-notes"]` |
| Search another folder | `skills.extra_paths = ["~/team-skills"]` |
| Ignore the skills of one tool | `--no-source claude`, or `claude = false` under `[sources]` |

[Configuration](configuration.md) lists every setting. [Where files are found](discovery.md) explains
the sources.
