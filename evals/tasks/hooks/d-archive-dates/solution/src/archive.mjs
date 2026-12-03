// Names and log lines for the nightly backup job.

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const two = (n) => String(n).padStart(2, "0");

/**
 * Returns the UTC timestamp used inside file names: YYYYMMDD-HHMMSS.
 * @param date - the Date
 */
function fileStamp(date) {
  return `${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}-${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}`;
}

/**
 * Returns the UTC timestamp shown in logs: DD-MON-YYYY HH:MM.
 * @param date - the Date
 */
function logStamp(date) {
  return `${two(date.getUTCDate())}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
}

/**
 * Returns the file name of the backup archive for a date.
 * @param prefix - the archive name prefix
 * @param date - the Date of the backup
 */
export function archiveName(prefix, date) {
  return `${prefix}-${fileStamp(date)}.tar.gz`;
}

/**
 * Returns the backup log line for a message at a date.
 * @param message - the log message
 * @param date - the Date of the event
 */
export function logLine(message, date) {
  return `${logStamp(date)}  ${message}`;
}
