// Route handlers. Each gets { params, body } and returns { status, body }.

import { allUsers, addUser, removeUser } from "./store.mjs";

/**
 * Lists every user.
 */
export function listUsers() {
  return { status: 200, body: allUsers() };
}

/**
 * Returns one user or a 404.
 * @param request - { params }
 */
export function getUser({ params }) {
  const user = allUsers().find((u) => u.id === params.id);
  return user ? { status: 200, body: user } : { status: 404 };
}

/**
 * Creates a user from the request body.
 * @param request - { body }
 */
export function createUser({ body }) {
  return { status: 201, body: addUser(body.name) };
}

/**
 * Deletes a user and answers 204, or answers 404 when there is no such user.
 * @param request - { params }
 */
export function deleteUser({ params }) {
  return removeUser(params.id) ? { status: 204 } : { status: 404 };
}
