import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, parseCsvObjects, toCsv } from "../src/csv.js";

test("parseCsv reads plain and quoted fields", () => {
  assert.deepEqual(parseCsv("a,b,c\n1,2,3\n"), [["a", "b", "c"], ["1", "2", "3"]]);
  assert.deepEqual(parseCsv('"x,y","say ""hi""",z'), [["x,y", 'say "hi"', "z"]]);
  assert.deepEqual(parseCsv('"line1\nline2",b'), [["line1\nline2", "b"]]);
});

test("parseCsv handles CRLF, empty fields and empty text", () => {
  assert.deepEqual(parseCsv("a,b\r\n,\r\n"), [["a", "b"], ["", ""]]);
  assert.deepEqual(parseCsv(""), []);
});

test("parseCsv rejects broken quotes", () => {
  assert.throws(() => parseCsv('"abc'), /unterminated quote/);
  assert.throws(() => parseCsv('"abc"x,1'), /unexpected character after closing quote/);
});

test("parseCsvObjects uses the header", () => {
  assert.deepEqual(parseCsvObjects("n,v\na,1\nb\n"), [{ n: "a", v: "1" }, { n: "b", v: "" }]);
  assert.throws(() => parseCsvObjects("n\na,b\n"), /row 1 has too many fields/);
});

test("toCsv quotes only when needed", () => {
  assert.equal(toCsv([["a", "b,c", 'q"q'], [1, null, "x\ny"]]), 'a,"b,c","q""q"\n1,,"x\ny"\n');
  assert.equal(toCsv([]), "");
});
