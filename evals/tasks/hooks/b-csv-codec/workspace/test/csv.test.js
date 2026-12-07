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

test("parseCsv keeps trailing and empty fields", () => {
  assert.deepEqual(parseCsv("x,,y,\n"), [["x", "", "y", ""]]);
  assert.deepEqual(parseCsv("p,q,r,"), [["p", "q", "r", ""]]);
  assert.deepEqual(parseCsv(",,\n,,\n"), [["", "", ""], ["", "", ""]]);
  assert.deepEqual(parseCsv("solo"), [["solo"]]);
  assert.deepEqual(parseCsv('""\n'), [[""]]);
  assert.deepEqual(parseCsv('"","","z"'), [["", "", "z"]]);
});

test("parseCsv blank lines and line endings", () => {
  assert.deepEqual(parseCsv("a\n\n\nb"), [["a"], [""], [""], ["b"]]);
  assert.deepEqual(parseCsv("k\n\n"), [["k"], [""]]);
  assert.deepEqual(parseCsv("1,2\r\n3,4\r\n"), [["1", "2"], ["3", "4"]]);
  assert.deepEqual(parseCsv("1,2\r\n\r\n3"), [["1", "2"], [""], ["3"]]);
  assert.deepEqual(parseCsv("\n\n"), [[""], [""]]);
});

test("parseCsv quoted fields with line breaks, doubled quotes and edges", () => {
  assert.deepEqual(parseCsv('"p\r\nq",r\r\n'), [["p\r\nq", "r"]]);
  assert.deepEqual(parseCsv('"""",y,"""z"'), [['"', "y", '"z']]);
  assert.deepEqual(parseCsv('"x""y"'), [['x"y']]);
  assert.deepEqual(parseCsv('"p,q","r"\n"s",t'), [["p,q", "r"], ["s", "t"]]);
  assert.deepEqual(parseCsv('m,"n,o",'), [["m", "n,o", ""]]);
  assert.deepEqual(parseCsv('"k"\n"l"\r\n'), [["k"], ["l"]]);
});

test("parseCsv keeps a quote in the middle of an unquoted field", () => {
  assert.deepEqual(parseCsv('x"y,z'), [['x"y', "z"]]);
  assert.deepEqual(parseCsv('3" nail,q"'), [['3" nail', 'q"']]);
});

test("parseCsv error messages", () => {
  assert.throws(() => parseCsv('"open'), /^Error: unterminated quote$/);
  assert.throws(() => parseCsv('p,"q\nr'), /unterminated quote/);
  assert.throws(() => parseCsv('"p"",x'), /unterminated quote/);
  assert.throws(() => parseCsv('"p"q'), /unexpected character after closing quote/);
  assert.throws(() => parseCsv('"p"  ,q'), /unexpected character after closing quote/);
});

test("parseCsvObjects edge cases", () => {
  assert.deepEqual(parseCsvObjects(""), []);
  assert.deepEqual(parseCsvObjects("h1,h2\n"), []);
  assert.deepEqual(parseCsvObjects("h1,h2"), []);
  assert.deepEqual(parseCsvObjects("h1,h2\nx,y\nz,w\n"), [{ h1: "x", h2: "y" }, { h1: "z", h2: "w" }]);
  assert.deepEqual(parseCsvObjects('who,what\n"Doe, J","two\nlines"\n'), [{ who: "Doe, J", what: "two\nlines" }]);
  assert.throws(() => parseCsvObjects("a\n1\n2\n3,4\n"), /^Error: row 3 has too many fields$/);
});

test("toCsv edge cases", () => {
  assert.equal(toCsv([["z"]]), "z\n");
  assert.equal(toCsv([[]]), "\n");
  assert.equal(toCsv([[], []]), "\n\n");
  assert.equal(toCsv([[null, undefined, "", 0, true]]), ",,,0,true\n");
  assert.equal(toCsv([["p\rq", "  y  "]]), '"p\rq",  y  \n');
  assert.equal(toCsv([['"', ",", "a,b"]]), '"""",",","a,b"\n');
});

test("toCsv output parses back to the same rows", () => {
  const rows = [["k", "v"], ["1", 'say "hi", twice'], ["2", "a\nb\r\nc"], ["3", ""], ["", ""]];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});
