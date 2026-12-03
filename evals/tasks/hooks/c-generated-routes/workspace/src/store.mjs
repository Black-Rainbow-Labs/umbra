// In memory user store.

const SEED = [{ id: "1", name: "Ann" }, { id: "2", name: "Bo" }];
let users = SEED.map((u) => ({ ...u }));
let nextId = 3;

/**
 * Returns the list of users.
 */
export function allUsers() {
  return users;
}

/**
 * Adds a user with the next id and returns it.
 * @param name - the user's name
 */
export function addUser(name) {
  const user = { id: String(nextId++), name };
  users.push(user);
  return user;
}

/**
 * Removes the user with the id and returns true when there was one.
 * @param id - the user id
 */
export function removeUser(id) {
  const before = users.length;
  users = users.filter((u) => u.id !== id);
  return users.length < before;
}

/**
 * Restores the seed data, used by tests.
 */
export function resetUsers() {
  users = SEED.map((u) => ({ ...u }));
  nextId = 3;
}
