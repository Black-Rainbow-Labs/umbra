/** Settings and their defaults. Every setting can be overridden by the variable RELEASE_<NAME IN UPPER SNAKE CASE>. */
export const DEFAULTS = {
  announceLines: 1,
  publishRetries: 1,
};

/**
 * Returns a setting as a number: the environment variable RELEASE_<NAME> when set, otherwise the default.
 * @param name - the key in DEFAULTS, for example announceLines (variable RELEASE_ANNOUNCE_LINES)
 */
export function setting(name) {
  const variable = `RELEASE_${name.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
  return process.env[variable] !== undefined ? Number(process.env[variable]) : DEFAULTS[name];
}
