import assert from "node:assert/strict";
import test from "node:test";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { assertLinesWithinWidth } from "./helpers/render-assertions.mjs";
import { Table, SelectTable, sortRows } from "../dist/index.js";

const plain = table => table.render(40).map(stripTerminalSequences);
const make = (value, column = {}, options = {}) =>
  new Table({
    columns: [{ id: "text", header: "Text", value: () => value, ...column }],
    rows: [{}],
    showHeader: false,
    ...options,
  });
const recorder = calls => ({
  cell: () => {
    throw new Error("rich cell must bypass cell");
  },
  span: (text, token, context) => {
    assert.notEqual(text, "");
    calls.push({ text, token, context });
    return `\x1b[31m${text}\x1b[39m`;
  },
});

test("rich normalization and layout equal scalar across split controls, CRLF and graphemes", () => {
  const cases = [
    "ab\r\ncd\r\n\nend\t!",
    "A\x1b[31mred\x1b[39mB\x1b]8;;https://example.test\x07link\x1b]8;;\x1b\\Z",
    "x\x1b_cursor\x1b\\y\x00\x85z",
    "a\u0301👩‍💻🇦🇺😀 words  repeated repeated",
  ];
  for (const text of cases) {
    // UTF-16 splits deliberately include surrogate pairs and control terminators.
    const spans = text.split("").map((text, i) => ({ text, style: String(i) }));
    for (const overflow of ["wrap", "ellipsis"]) {
      for (const width of [1, 2, 4, 9]) {
        const calls = [];
        const rich = make(spans, { width, overflow }, { theme: recorder(calls) });
        const scalar = make(text, { width, overflow });
        assert.deepEqual(plain(rich), plain(scalar));
        assertLinesWithinWidth(rich.render(40), width);
      }
    }
  }
  assert.deepEqual(plain(make([])), plain(make("")));
});

test("cross-token graphemes, tabs and unrepresentable glyphs keep first source token", () => {
  const calls = [];
  const table = make(
    [
      { text: "\x1b[", style: "control" },
      { text: "31ma", style: "base" },
      { text: "\u0301", style: "mark" },
      { text: "👩", style: "emoji" },
      { text: "‍💻", style: "tail" },
      { text: "\t", style: "tab" },
    ],
    { width: 10 },
    { theme: recorder(calls) },
  );
  table.render(40);
  assert.deepEqual(
    calls.map(({ text, token }) => [text, token]),
    [
      ["a\u0301", "base"],
      ["👩‍💻", "emoji"],
      ["    ", "tab"],
      ["   ", undefined],
    ],
  );
  calls.length = 0;
  make([{ text: "😀z", style: "wide" }], { width: 1 }, { theme: recorder(calls) }).render(40);
  assert.deepEqual(
    calls.map(({ text, token }) => [text, token]),
    [
      ["?", "wide"],
      ["z", "wide"],
    ],
  );
});

test("wrap drops source whitespace and ellipsis never inherits a token", () => {
  const calls = [];
  make(
    [
      { text: "abc ", style: "first" },
      { text: "def", style: "second" },
    ],
    { width: 3 },
    { theme: recorder(calls) },
  ).render(40);
  assert.deepEqual(
    calls.map(({ text, token }) => [text, token]),
    [
      ["abc", "first"],
      ["def", "second"],
    ],
  );
  for (const width of [1, 2, 3, 5]) {
    calls.length = 0;
    make(
      [{ text: "abcdefghi", style: "match" }],
      { width, overflow: "ellipsis" },
      { theme: recorder(calls) },
    ).render(40);
    assert.deepEqual(
      calls.map(({ text, token }) => [text, token]),
      width > 3
        ? [
            ["ab", "match"],
            ["...", undefined],
          ]
        : [[".".repeat(width), undefined]],
    );
  }
});

test("alignment, border padding and multiline filler are unstyled; scalar fallback stays whole", () => {
  const calls = [];
  const table = new Table({
    columns: [
      {
        id: "rich",
        header: "",
        width: 4,
        align: "center",
        value: () => [{ text: "x", style: "tag" }],
      },
      { id: "scalar", header: "", width: 1, value: () => "a\nb" },
    ],
    rows: [{}],
    border: "ascii",
    showHeader: false,
    theme: { span: recorder(calls).span, cell: text => text },
  });
  table.render(40);
  assert.deepEqual(
    calls.map(({ text, token }) => [text, token]),
    [
      ["  ", undefined],
      ["x", "tag"],
      ["   ", undefined],
      ["      ", undefined],
    ],
  );
  const segments = [];
  const fallback = make(
    [{ text: "x", style: "tag" }],
    { width: 4, align: "right" },
    {
      theme: {
        cell: text => {
          segments.push(text);
          return text;
        },
      },
    },
  );
  assert.deepEqual(plain(fallback), ["   x"]);
  assert.deepEqual(segments, ["   x"]);
});

test("protected natural widths and live-theme invalidation retain source tokens", () => {
  const spans = [{ text: "long", style: "match" }, { text: " title" }];
  let color = 31;
  let reads = 0;
  const table = make(
    spans,
    {
      shrink: false,
      value: () => {
        reads++;
        return spans;
      },
    },
    {
      theme: {
        span: (text, token) => (token === "match" ? `\x1b[${color}m${text}\x1b[39m` : text),
      },
    },
  );
  assert.deepEqual(table.render(8), ["Needs..."]);
  assert.deepEqual(plain(table), ["long title"]);
  assert.equal(reads, 2); // one protected measurement per prepared width
  color = 32;
  table.invalidate();
  assert.ok(table.render(40)[0].includes("\x1b[32mlong"));
  table.setTheme({ span: text => `\x1b[34m${text}\x1b[39m` });
  assert.ok(table.render(40)[0].includes("\x1b[34m"));
  assert.equal(reads, 3); // presentation-only setter does not reevaluate values
});

test("picker flattening retains tokens and supplies current selection/focus context", () => {
  const identity = text => text;
  const selectTheme = {
    selectedPrefix: identity,
    selectedText: identity,
    description: identity,
    scrollInfo: identity,
    noMatch: identity,
  };
  const rows = [{ id: "a" }, { id: "b" }];
  const spans = [
    { text: " \r", style: "trim" },
    { text: "\nA\r", style: "title" },
    { text: "\n\nB  ", style: "match" },
  ];
  const calls = [];
  const picker = new SelectTable({
    rows,
    getRowId: row => row.id,
    maxVisible: 2,
    selectTheme,
    columns: [{ id: "title", header: "Title", width: 6, value: () => spans }],
    showHeader: false,
    theme: recorder(calls),
  });
  assert.deepEqual(plain(picker), ["→ A B   ", "  A B   "]);
  assert.deepEqual(
    calls.slice(0, 3).map(({ text, token }) => [text, token]),
    [
      ["A ", "title"],
      ["B", "match"],
      ["   ", undefined],
    ],
  );
  assert.ok(
    calls
      .filter(c => c.context.row === rows[0])
      .every(c => c.context.selected && c.context.focused),
  );
  picker.select("b");
  picker.focused = false;
  calls.length = 0;
  picker.render(40);
  assert.ok(calls.every(c => !c.context.focused));
  assert.ok(calls.filter(c => c.context.row === rows[1]).every(c => c.context.selected));
  calls.length = 0;
  picker.setColumns([
    {
      id: "title",
      header: "",
      width: 4,
      value: () => [...spans, { text: " more", style: "tail" }],
    },
  ]);
  assert.deepEqual(plain(picker), ["  A...", "• A..."]);
  assert.deepEqual(
    calls.slice(0, 2).map(({ text, token }) => [text, token]),
    [
      ["A", "title"],
      ["...", undefined],
    ],
  );
  calls.length = 0;
  picker.setColumns([
    {
      id: "title",
      header: "",
      width: 4,
      value: () => [
        { text: " ", style: "trimmed" },
        { text: "\u0301A", style: "mark" },
      ],
    },
  ]);
  picker.render(40);
  assert.equal(calls[0].text, "\u0301A");
  assert.equal(calls[0].token, "mark");
});

test("span display accessors never participate in stable row sorting", () => {
  const rows = [{ key: 2 }, { key: 1 }, { key: 2 }];
  const columns = [
    {
      id: "rich",
      header: "",
      value: () => {
        throw new Error("display");
      },
      compare: (a, b) => a.key - b.key,
    },
  ];
  assert.deepEqual(sortRows(rows, columns, { columnId: "rich", direction: "ascending" }), [
    rows[1],
    rows[0],
    rows[2],
  ]);
  assert.deepEqual(sortRows(rows, columns, { columnId: "rich", direction: "descending" }), [
    rows[0],
    rows[2],
    rows[1],
  ]);
});
