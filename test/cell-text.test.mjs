import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCellText } from "../dist/cell-text.js";

test("cell values preserve zero and false while nullish values are empty", () => {
  assert.equal(normalizeCellText(0), "0");
  assert.equal(normalizeCellText(false), "false");
  assert.equal(normalizeCellText(12.5), "12.5");
  assert.equal(normalizeCellText(null), "");
  assert.equal(normalizeCellText(undefined), "");
});

test("literal Unicode and markup survive normalization", () => {
  const text = "東京 👩‍💻 e\u0301 | **bold** [red] literal";
  assert.equal(normalizeCellText(text), text);
});

test("multiline cell content has consistent newlines and tab expansion", () => {
  assert.equal(normalizeCellText("a\r\nb\rc\td\ne"), "a\nb\nc    d\ne");
});

test("terminal styling and commands in cell data do not pass into output", () => {
  for (const value of [
    "\x1b[31mhello\x1b[0m",
    "\x1b[2Jhello\x1b[H",
    "\x1b]8;;https://example.com\x07hello\x1b]8;;\x07",
    "\x1b]52;c;c2VjcmV0\x07hello",
    "\x00\x07hello\x1b",
  ]) {
    assert.equal(normalizeCellText(value), "hello");
  }
});
