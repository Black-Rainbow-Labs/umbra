import { readAll } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Prints the ids of notes whose title or body contains the text: `search <text>`.
 * @param args - the parsed arguments
 */
export function search(args) {
  const text = args.positional[0];
  if (!text) throw new UsageError("search needs text");
  for (const note of readAll(args.options)) if (`${note.title} ${note.body}`.includes(text)) console.log(note.id);
}
