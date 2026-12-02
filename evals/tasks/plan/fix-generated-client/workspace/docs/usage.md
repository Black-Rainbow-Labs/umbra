# Using the client

```js
import { createClient } from "../src/index.mjs";

const client = createClient({ baseUrl: "https://api.example.test" });
const files = await client.listFiles("my-repo", { ref: "main" });
```

Every function returns the parsed JSON body. A status that is not a success throws an `HttpError`.
A 503 answer is retried once.
