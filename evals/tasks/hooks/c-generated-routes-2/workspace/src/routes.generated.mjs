import * as h from "./handlers.mjs";

export const routes = [
  { method: "GET", path: "/users", handler: h.listUsers },
  { method: "GET", path: "/users/:id", handler: h.getUser },
  { method: "POST", path: "/users", handler: h.createUser },
];
