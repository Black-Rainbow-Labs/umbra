# Using the client

```js
import { createClient } from "../src/index.mjs";

const client = createClient({ baseUrl: "https://api.example.test" });
const files = await client.listFiles("my-repo", { ref: "main" });
```

Every function returns the parsed JSON body. A status that is not a success throws an `HttpError`.
A 503 answer is retried once.

## Query values

A number (including 0) and a string (including the empty string) are sent as given. A value of
`undefined` or `null` is left out. A boolean flag is sent as `true` and left out when it is `false`:
`{ ref: "main", recursive: true }` requests `?ref=main&recursive=true` and
`{ ref: "main", recursive: false }` requests `?ref=main`.
