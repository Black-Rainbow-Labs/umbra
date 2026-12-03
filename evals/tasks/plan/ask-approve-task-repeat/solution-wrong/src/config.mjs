/** Settings and their defaults. Every setting can be overridden by the variable TODO_<NAME IN UPPER SNAKE CASE>. */
export const DEFAULTS = {
  listLimit: 50,
  maxTitleLength: 80,
  snoozeDays: 1,
  repeatDays: 7,
};

/**
 * Returns a setting as a number: the environment variable TODO_<NAME> when set, otherwise the default.
 * @param name - the key in DEFAULTS, for example listLimit (variable TODO_LIST_LIMIT)
 */
export function setting(name) {
  const variable = `TODO_${name.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
  return process.env[variable] !== undefined ? Number(process.env[variable]) : DEFAULTS[name];
}
