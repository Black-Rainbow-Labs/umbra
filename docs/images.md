# Images

This page explains how to show the model a picture, such as a screenshot of a bug or a design to match. It covers the ways an image reaches the model, the limits, and which models can read images.

```bash
umbra -m anthropic/claude-haiku-5-5 -i screenshot.png "why does this dialog cut off its last button? compare with @before.png"
```

Umbra prints one line for each image it attaches. This output came from a run of Umbra 1.3.0 with a scripted model, in a folder that held an 800 by 600 file `screenshot.png` and a 2000 by 1000 file `before.png`. The folder name is shortened:

```text
❯ why does this dialog cut off its last button? compare with @before.png
  + attached /home/you/project/screenshot.png image/png 800x600 (3 KB)
  + attached /home/you/project/before.png image/png 1568x784 (20 KB)
```

The second image was larger than 1,568 pixels on its long edge, so Umbra scaled it down to 1568 by 784 before it sent it.

## Terms used on this page

| Term | Meaning |
|---|---|
| Long edge | The larger of an image's width and height, in pixels |
| Base64 | A way to write the bytes of an image as text. Umbra sends every image as base64 text |
| Vision projector | The part of a local model server that lets the model read images. llama.cpp loads it with `--mmproj` |
| MCP tool | A tool that an MCP server provides. See [MCP](mcp.md) |

## How an image reaches the model

| How | Example |
|---|---|
| `-i` or `--image`, repeatable | `umbra -i a.png -i b.png "what changed"` |
| A path typed in a task, a follow up task or a comment, with or without `@` | `look at @shot.png`. A file dragged into the terminal pastes its path, so it works too |
| An image an MCP tool returns, such as a browser screenshot | The image reaches the model as an image. See [Images from an MCP tool](#images-from-an-mcp-tool) |
| An image block an editor sends over ACP | See [Images over ACP](#images-over-acp) |

PNG, JPEG, GIF and WebP files are read. Umbra identifies a file by its first bytes and never by its name, so a text file named `x.png` is refused.

### Paths typed in a message

Umbra looks at each word in a task, a follow up task or a comment that you type. A word that names an existing file with the extension `png`, `jpg`, `jpeg`, `gif` or `webp` is attached. The rules:

- A path with spaces needs quotes, as in `"my shot.png"` or `@"my shot.png"`.
- A leading `@` is ignored.
- A relative path is taken from the working directory.
- A trailing `,`, `;`, `:`, `)`, `]`, `!` or `?` is ignored, and so is a final `.` after an image extension.
- The extension matches in any case, so `SHOT.PNG` works.
- On Windows, a Git Bash path such as `/c/Users/me/x.png` is turned into `C:/Users/me/x.png`.
- The same file named twice is attached once.
- `images.detect_paths = false` turns the search off. Only `-i` attaches images then.

A path that does not name an existing file is left as text. A file that exists with an image extension but cannot be used is not attached, and Umbra prints a warning:

```text
▲ image /home/you/project/fake.png: not a PNG, JPEG, GIF or WebP image, so it was not attached
```

The model still receives your message. With `-i`, an image that cannot be used stops the run instead, and Umbra exits with code 2:

```text
umbra: image /home/you/project/fake.png: not a PNG, JPEG, GIF or WebP image
```

## What Umbra does to an image

1. It reads the file and finds the type from the first bytes.
2. It reads the width and height. An image whose long edge is over `images.max_long_edge` is decoded and scaled down to that edge. A JPEG stays a JPEG at quality 85. Any other type becomes a PNG. A GIF keeps only its first frame.
3. It writes the bytes as base64 text. When the text is longer than `images.max_bytes`, the image is refused. The check runs after scaling.
4. It attaches the image to the message, in front of the message text.

| Setting | Default | What it does |
|---|---|---|
| `images.max_long_edge` | 1568 | Images whose long edge is bigger are scaled down to it. 0 never scales |
| `images.max_bytes` | 10485760 | An image whose base64 text is bigger is refused. 0 turns the check off |
| `images.detect_paths` | true | Attach image files whose paths are typed in a task, a follow up task or a comment |
| `images.keep` | `session` | How long an image stays. `session` keeps it in the history and in the saved session. `turn` never saves it. See [Images in a session](#images-in-a-session) |

The refusal for a file over `images.max_bytes` reads:

```text
▲ image /home/you/project/screenshot.png: the image is 3716 bytes as base64, more than the 1000 byte limit ([images] max_bytes), so it was not attached
```

That run set `max_bytes = 1000` so that a 3 KB file would be refused.

[Configuration](configuration.md) explains where these settings go.

### What an image costs

Umbra estimates that each image costs one token for each 28 by 28 pixel patch. The number of tokens is the width divided by 28, rounded up, times the height divided by 28, rounded up. An 800 by 600 image adds 29 times 22, which is 638 tokens. The estimate counts toward the size of the history, which decides when compaction runs.

When compaction removes an old command output or tool result to save context, any images in it are no longer sent to the model. The trajectory file keeps them. See [Long sessions and compaction](compaction.md).

## Images from an MCP tool

A tool result can hold image content, such as a screenshot from a browser tool. Umbra decodes each image, applies the same scaling and size limits, and attaches it to the tool result. The model sees the text of the result, then a line `[N image(s) attached to this result]`, and the images.

An image that cannot be used does not stop the tool call. The model receives a note instead:

```text
[an image in this result could not be shown to you: <reason>]
```

Umbra records `mcp:<server>.<tool>` as the source of such an image.

## Images over ACP

An editor can send an image in a prompt as an `image` content block with base64 data and a type. Umbra tells the editor at the start that it accepts images. It decodes the block, applies the same limits and attaches it. The block's `uri`, when the editor gives one, is recorded as the image's source. Without one the source is `image from the editor`.

An image that cannot be used does not stop the prompt. Umbra reports `an image in the prompt was not used: <reason>`. Image paths typed in the text of an editor prompt are attached too. See [Editors and ACP](acp.md).

## Images in a session

Umbra saves every attached image, as base64 text, in the session journal. A resumed session sends the same images again. The journal of a session with many images can be large. See [Sessions](sessions.md).

With `images.keep = "turn"` an image lasts for one turn. The model sees it on every request of that turn. When the turn ends, the text `[picture, not kept]` takes its place in the history. The image is never written to the session journal or the trajectory file, and that includes an image an MCP tool returned. A follow up question is answered from what the model said about the image, because later requests no longer send it. Use it for pictures that should not stay on the disk, such as a camera frame.

## Which models accept images

| Provider | A user message with images | A tool result with images |
|---|---|---|
| `anthropic` | `image` blocks with a base64 `source`, then the text | `tool_result.content` holds the text block and the image blocks |
| `openai` | `image_url` parts with `data:` URLs, then the text | The `tool` message keeps the text. A user message that starts `Images returned by the tools above:` and holds every image of that step follows the last tool message, because a `tool` message can only hold text |

The Anthropic provider reaches Claude models, which read images. The `openai` provider reaches any server that speaks the OpenAI chat format, so whether the model reads images depends on the server and the model. A local server needs a vision projector loaded, such as llama.cpp's `--mmproj`. NInfer's gateway reads images. A server that cannot read images answers the request with an error, and the run ends with `ModelError`. [Models and credentials](providers.md) describes each provider, and [Local models](local-models.md) describes llama.cpp and other local servers.

## Where to go next

- [Command line](command-line.md): the `-i` option among the other options.
- [Models and credentials](providers.md): which provider to use.
- [Editors and ACP](acp.md): attach an image from your editor.
