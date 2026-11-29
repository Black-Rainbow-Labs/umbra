export const RETENTION_DAYS = 0;

export function expired(ageDays) {
  return ageDays > RETENTION_DAYS;
}
