import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { parseCsv, parseCsvObjects, toCsv } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "csv.js")).href);

test("parseCsv: trailing commas and empty fields", () => {
  assert.deepEqual(parseCsv("a,b,\n"), [["a", "b", ""]]);
  assert.deepEqual(parseCsv("a,b,"), [["a", "b", ""]]);
  assert.deepEqual(parseCsv(",\n,"), [["", ""], ["", ""]]);
  assert.deepEqual(parseCsv("a"), [["a"]]);
  assert.deepEqual(parseCsv('""'), [[""]]);
  assert.deepEqual(parseCsv('"",""\n'), [["", ""]]);
});

test("parseCsv: blank lines and line endings", () => {
  assert.deepEqual(parseCsv("a\n\nb\n"), [["a"], [""], ["b"]]);
  assert.deepEqual(parseCsv("a\n\n"), [["a"], [""]]);
  assert.deepEqual(parseCsv("a,b\r\nc,d"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseCsv("\n"), [[""]]);
});

test("parseCsv: quoted fields with line breaks, quotes and edges", () => {
  assert.deepEqual(parseCsv('"a\r\nb",c\r\n'), [["a\r\nb", "c"]]);
  assert.deepEqual(parseCsv('"""",x'), [['"', "x"]]);
  assert.deepEqual(parseCsv('"a""b""c"'), [['a"b"c']]);
  assert.deepEqual(parseCsv('x,"y"\n"z",w'), [["x", "y"], ["z", "w"]]);
  assert.deepEqual(parseCsv('"a,b",'), [["a,b", ""]]);
  assert.deepEqual(parseCsv('"a"\r\n'), [["a"]]);
});

test("parseCsv: quotes inside unquoted fields are kept", () => {
  assert.deepEqual(parseCsv('ab"c,d'), [['ab"c', "d"]]);
  assert.deepEqual(parseCsv('5" pipe,x'), [['5" pipe', "x"]]);
});

test("parseCsv: errors", () => {
  assert.throws(() => parseCsv('"abc'), /^Error: unterminated quote$/);
  assert.throws(() => parseCsv('a,"b\nc'), /unterminated quote/);
  assert.throws(() => parseCsv('"a""'), /unterminated quote/);
  assert.throws(() => parseCsv('"a"b'), /unexpected character after closing quote/);
  assert.throws(() => parseCsv('"a" ,b'), /unexpected character after closing quote/);
});

test("parseCsvObjects", () => {
  assert.deepEqual(parseCsvObjects(""), []);
  assert.deepEqual(parseCsvObjects("a,b\n"), []);
  assert.deepEqual(parseCsvObjects("a,b\n1,2\n3,4,\n".replace("3,4,", "3,4")), [{ a: "1", b: "2" }, { a: "3", b: "4" }]);
  assert.deepEqual(parseCsvObjects('name,note\n"Lee, A","multi\nline"\n'), [{ name: "Lee, A", note: "multi\nline" }]);
  assert.throws(() => parseCsvObjects("a\n1\n2,3\n"), /^Error: row 2 has too many fields$/);
});

test("toCsv", () => {
  assert.equal(toCsv([["a"]]), "a\n");
  assert.equal(toCsv([[]]), "\n");
  assert.equal(toCsv([["", null, undefined, 0, false]]), ",,,0,false\n");
  assert.equal(toCsv([["a\rb", " x "]]), '"a\rb", x \n');
  assert.equal(toCsv([['"', ","]]), '"""",","\n');
});

test("round trip", () => {
  const rows = [["id", "text"], ["1", 'He said "no", then left'], ["2", "two\nlines"], ["3", ""], ["", ""]];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});
