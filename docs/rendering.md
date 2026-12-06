# How replies are drawn

The fullscreen view draws each reply from its Markdown: headings, lists, quotes, tables, links,
fenced code with syntax colors, footnotes, math and Mermaid diagrams. This page shows what each
element looks like on the screen and what Umbra does when it cannot draw one. The inline view prints
the Markdown source of a reply when its output goes to a pipe. [The inline view](terminal.md#the-inline-view)
explains that.

## Terms used on this page

| Term | Meaning |
|---|---|
| Fence | The three backticks that open and close a block of code. The first word after the opening fence is the fence's language |
| Inline math | Math between `$...$` or `\(...\)`, drawn inside a line of text |
| Display math | Math between `$$...$$` or `\[...\]`, drawn as a block of rows |
| Escape sequence | A sequence of control characters that tells a terminal to draw a color or a link |

## Markdown

Each Markdown element is drawn like this:

| Markdown | How it looks |
|---|---|
| `# Heading`, `## Heading`, `### Heading` | Bold. A level 1 heading is also underlined. A heading of level 4 or deeper is plain text |
| `**bold**`, `*italic*`, `~~strikethrough~~` | Bold, italic and crossed out text |
| `` `code` `` | The code in its own color |
| `- item` and `1. item` | Bullets and numbers, indented one step for each level |
| `- [x] done`, `- [ ] to do` | `☑` and `☐` |
| `> quote` | The text after a `▎` bar |
| A table | Box characters around each cell |
| `---` | A horizontal rule |
| A fenced block | A `│` bar on the left of every row, and the language on the first row |
| `[text](https://example.com)` | The text underlined, then the URL in dim parentheses |
| `![alt](image.png)` | Drawn like a link. Umbra does not show the image |
| Raw HTML | Shown as text |

A link whose text is its URL shows the URL once. A link to an `http`, `https` or `file:` address is
also a clickable link in terminals that support the OSC 8 escape sequence. Other addresses are drawn
as text. Control characters in a reply are removed before it is drawn.

A long line is wrapped to the width of the screen. A row of code that is longer than the width wraps
at a `↪` mark.

## Footnotes

A footnote reference such as `[^1]` is drawn as `[1]`, numbered in the order the references first
appear. The definitions are drawn at the end of the reply, under a rule of 20 columns:

```text
● Umbra draws footnotes at the end of the reply.[1]

  ────────────────────
  [1] This is the footnote text.
```

## Math

Math between `$...$` or `\(...\)` is drawn inside the line with Unicode characters, such as
`πr²`, `x₁ ≤ α → ∞` and `∑ᵢ₌₁ⁿ i = (n(n + 1))/2`. Math between `$$...$$` or `\[...\]` is drawn as a
block of rows centered in the reply:

```text
● Here is a matrix:

                                                ⎛a  b⎞
                                                ⎝c  d⎠

  And a limit:

                                                sin x
                                           lim ─────── = 1
                                           x→0    x
```

Display math draws these parts:

| TeX | How it is drawn |
|---|---|
| `\frac{a}{b}` | The numerator over a line over the denominator |
| `\sqrt{x}` | The root sign with a bar over the contents |
| `\sum`, `\prod`, `\int` with limits | The limits above and below the sign |
| `\lim` with a subscript | The subscript below the name |
| `\begin{pmatrix}`, `\begin{bmatrix}` and the other matrix forms | Rows and columns in tall brackets |

Superscripts and subscripts use Unicode small characters when every character has one, and `^(...)`
or `_(...)` when one does not. A block of math wider than the reply is drawn as one line in the
inline form, which wraps at the width of the reply. A TeX command Umbra does not know is drawn as its
name without the backslash. Math inside a code span or a fenced block is left
as written.

## Mermaid diagrams

A fenced block whose language is `mermaid` is drawn as a diagram made of box characters. Umbra draws
three kinds:

| Diagram | What is drawn |
|---|---|
| `graph`, `flowchart` and `flowchart-elk` | Nodes as boxes in layers, with `TD`, `TB`, `BT`, `LR` and `RL`. Rectangles, rounded shapes and decisions have their own corners. Links show `▼` and the other arrowheads, dotted and thick lines, and their labels |
| `sequenceDiagram` | A box and a lifeline for each participant, each message as a labeled arrow, notes as boxes, `loop`, `alt` and the other blocks as dotted rows, and `autonumber` |
| `pie` | One bar per slice, scaled to the largest slice, with its percent, and its value after `showData`. A bar is at most 40 columns long. The bars are colored when the screen has colors |

This flowchart is `A[Start] --> B{Is it working?}`, `B -->|Yes| C[Ship it]` and `B -->|No| D[Debug]`:

```text
       ┌───────┐
       │ Start │
       └───┬───┘
           │
           ▼
  ╱────────────────╲
  │ Is it working? │
  ╲────────┬───────╱
           │
     ╭─────┴──────╮
    Yes          No
     ▼            ▼
┌─────────┐   ┌───────┐
│ Ship it │   │ Debug │
└─────────┘   └───────┘
```

A flowchart in `LR` or `RL` that is wider than the reply is drawn top down. A line that styles or
groups nodes, such as `style`, `classDef`, `subgraph`, `end` and `click`, is skipped and not drawn.
The nodes inside a `subgraph` are drawn as ordinary nodes.

The diagram is shown as its source in a code block, with the language `mermaid` on the first row, in
these cases:

- The diagram type is not `graph`, `flowchart`, `flowchart-elk`, `sequenceDiagram` or `pie`, for
  example `classDiagram`.
- A flowchart has no node, a sequence diagram has no participant, or a pie chart has no slice or has
  values that add up to 0.
- A diagram is still wider than the reply after it is drawn. A pie chart whose label and percent leave
  fewer than 5 columns for a bar counts as too wide.

A statement in a flowchart that does not parse keeps what was read before the error, and the rest of
the diagram is drawn. A `%%` comment and a front matter block at the top of the diagram are left out.

## Syntax colors

`syntax_highlight = true`, the default, colors fenced code blocks and the shell command of an opened
command group. The colors are the 16 basic terminal colors, so they follow the terminal's theme. A
fence with no language, or a language Umbra does not know, is drawn without colors. Case does not
matter in the fence's language.

| Language | Fence names |
|---|---|
| Rust | `rust`, `rs` |
| Python | `python`, `py`, `python3` |
| JavaScript and TypeScript | `javascript`, `js`, `jsx`, `mjs`, `cjs`, `typescript`, `ts`, `tsx`, `mts` |
| Go | `go`, `golang` |
| C and C++ | `c`, `h`, `cpp`, `c++`, `cc`, `hpp`, `cxx`, `objc` |
| Java, Kotlin, C#, Swift, Scala, Dart | `java`, `kotlin`, `kt`, `kts`, `csharp`, `cs`, `c#`, `swift`, `scala`, `dart` |
| Ruby | `ruby`, `rb` |
| PHP | `php` |
| Shell | `bash`, `sh`, `shell`, `zsh`, `console`, `shellsession`, `fish`, `ksh` |
| PowerShell | `powershell`, `ps1`, `pwsh`, `ps` |
| SQL | `sql`, `postgres`, `postgresql`, `mysql`, `sqlite`, `plsql` |
| JSON | `json`, `jsonc`, `json5`, `jsonl` |
| TOML and settings files | `toml`, `ini`, `cfg`, `conf`, `properties`, `env`, `dotenv` |
| YAML | `yaml`, `yml` |
| CSS | `css`, `scss`, `sass`, `less` |
| Lua | `lua` |
| HTML and XML | `html`, `htm`, `xml`, `svg`, `xhtml`, `vue`, `plist` |
| Diff | `diff`, `patch`, `udiff` |

Colors are also left out with `NO_COLOR`, or in a terminal with `TERM=dumb`.
[Options, settings and environment variables for the screen](terminal.md#options-settings-and-environment-variables-for-the-screen)
lists the other switches.

## Where to go next

- [The terminal view](terminal.md): the header, the transcript, the status bar and every key.
- [Configuration](configuration.md): the `syntax_highlight` setting and the others.
