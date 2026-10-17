import assert from "node:assert/strict";
import test from "node:test";
import { matchSpans, Table, SelectTable } from "../dist/index.js";

const marked = text => ({ text, style: "match" });

function check(text, query, expected, options) {
  const actual = matchSpans(text, query, options);
  assert.deepEqual(actual, expected);
  assert.equal(actual.map(span => span.text).join(""), text);
  const boundaries = new Set([0]);
  for (const { index, segment } of new Intl.Segmenter(undefined, {
    granularity: "grapheme",
  }).segment(text)) {
    boundaries.add(index + segment.length);
  }
  let offset = 0;
  for (const span of actual) {
    offset += span.text.length;
    assert.ok(boundaries.has(offset), "every span ends at a source grapheme boundary");
  }
}

test("matches every literal occurrence ignoring case, with exact-case and token options", () => {
  check("Build build BUILD!", "build", [
    marked("Build"),
    { text: " " },
    marked("build"),
    { text: " " },
    marked("BUILD"),
    { text: "!" },
  ]);
  check("Build build", "build", [{ text: "Build " }, { text: "build", style: "hit" }], {
    caseSensitive: true,
    style: "hit",
  });
  check("a.b a*b", ".", [{ text: "a" }, marked("."), { text: "b a*b" }]);
});

test("merges overlapping, adjacent and repeated matches without losing source text", () => {
  check("banana", "ana", [{ text: "b" }, marked("anana")]);
  check("aaaa!", "aa", [marked("aaaa"), { text: "!" }]);
  check("ab ab", "ab", [marked("ab"), { text: " " }, marked("ab")]);
});

test("empty and unmatched queries return a single plain span", () => {
  check("Hello", "", [{ text: "Hello" }]);
  check("Hello", "missing", [{ text: "Hello" }]);
  check("", "", [{ text: "" }]);
  check("", "a", [{ text: "" }]);
});

test("partial matches expand to combining sequences, ZWJ emoji and flags", () => {
  check("x e\u0301 y", "E", [{ text: "x " }, marked("e\u0301"), { text: " y" }]);
  check("xe\u0301y", "\u0301y", [{ text: "x" }, marked("e\u0301y")]);
  check("a👩‍💻b👩‍💻c", "👩", [{ text: "a" }, marked("👩‍💻"), { text: "b" }, marked("👩‍💻"), { text: "c" }]);
  check("a🇦🇺b", "🇺", [{ text: "a" }, marked("🇦🇺"), { text: "b" }]);
});

test("length-changing lowercasing maps to original graphemes and later source offsets", () => {
  check("İxİX!", "x", [{ text: "İ" }, marked("x"), { text: "İ" }, marked("X"), { text: "!" }]);
  check("aİb", "i", [{ text: "a" }, marked("İ"), { text: "b" }]);
  check("aİXb", "i\u0307x", [{ text: "a" }, marked("İX"), { text: "b" }]);
  check("aixb", "İx", [{ text: "aixb" }]);
  check("Straße", "STRASSE", [{ text: "Straße" }]);
  check("ΟΣ", "οσ", [marked("ΟΣ")]);
  check("ΟΣ", "ος", [{ text: "ΟΣ" }]);
});

test("does not normalize Unicode or source whitespace", () => {
  check("é", "e\u0301", [{ text: "é" }]);
  check("a\tb\r\nc  d", "b\r\nc", [{ text: "a\t" }, marked("b\r\nc"), { text: "  d" }]);
  check("a\tb", "a    b", [{ text: "a\tb" }]);
});

test("Table and SelectTable resolve highlighted spans through their theme hook", () => {
  for (const Component of [Table, SelectTable]) {
    const calls = [];
    const component = new Component({
      rows: [{ id: "one", title: "Build build" }],
      columns: [{ id: "title", header: "Title", value: row => matchSpans(row.title, "BUILD") }],
      getRowId: row => row.id,
      maxVisible: 5,
      selectTheme: {
        selectedPrefix: text => text,
        selectedText: text => text,
        description: text => text,
        scrollInfo: text => text,
        noMatch: text => text,
      },
      showHeader: false,
      padding: 0,
      theme: {
        span: (text, style) => {
          calls.push({ text, style });
          return text;
        },
      },
    });
    assert.ok(component.render(40).some(line => line.includes("Build build")));
    assert.equal(
      calls
        .filter(call => call.style === "match")
        .map(call => call.text)
        .join(""),
      "Buildbuild",
    );
  }
});
