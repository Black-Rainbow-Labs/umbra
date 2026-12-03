// Backup retention rules.

/**
 * Tells whether a backup taken at `takenAt` is still kept at `now`: backups are kept 30 days.
 * @param takenAt - the Date the backup was taken
 * @param now - the current Date
 */
export function isKept(takenAt, now) {
  return now.getTime() - takenAt.getTime() <= 30 * 24 * 3600 * 1000;
}
