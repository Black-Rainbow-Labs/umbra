import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

process.env.TZ = "America/Los_Angeles";
const { archiveName, logLine } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "archive.mjs")).href);

test("archiveName uses the UTC file stamp and .tar.gz", () => {
  assert.equal(archiveName("db", new Date("2026-12-02T14:30:05Z")), "db-20261202-143005.tar.gz");
  assert.equal(archiveName("files", new Date("2027-01-01T00:00:00Z")), "files-20270101-000000.tar.gz");
  assert.equal(archiveName("x", new Date("2026-03-09T07:05:09Z")), "x-20260309-070509.tar.gz");
});

test("archiveName ignores the local time zone", () => {
  assert.equal(archiveName("db", new Date("2026-07-04T03:00:00Z")), "db-20260704-030000.tar.gz");
  assert.equal(archiveName("db", new Date("2026-12-31T23:59:59Z")), "db-20261231-235959.tar.gz");
});

test("logLine uses DD-MON-YYYY HH:MM in UTC, two spaces and the message", () => {
  assert.equal(logLine("backup started", new Date("2026-12-02T14:30:05Z")), "02-DEC-2026 14:30  backup started");
  assert.equal(logLine("done", new Date("2027-01-09T00:07:59Z")), "09-JAN-2027 00:07  done");
  assert.equal(logLine("a  b", new Date("2026-08-15T23:59:00Z")), "15-AUG-2026 23:59  a  b");
});

test("every month abbreviation is upper case English", () => {
  const names = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  names.forEach((name, month) => assert.equal(logLine("m", new Date(Date.UTC(2026, month, 15, 12, 0))), `15-${name}-2026 12:00  m`));
});
