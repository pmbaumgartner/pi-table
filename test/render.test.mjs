import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Table } from "../dist/index.js";

const columns = [
  { id: "name", header: "Name", width: 5, value: row => row.name },
  { id: "count", header: "N", width: 3, align: "right", value: row => row.count },
];

test("headers, left/right alignment, default padding and caller row order", () => {
  const rows = Object.freeze([
    Object.freeze({ name: "Zed", count: 0 }),
    Object.freeze({ name: "Amy", count: 12 }),
  ]);
  const table = new Table({ columns, rows });
  assert.deepEqual(table.render(20), [
    " Name     N ",
    " Zed      0 ",
    " Amy     12 ",
  ]);
  assert.deepEqual(rows, [{ name: "Zed", count: 0 }, { name: "Amy", count: 12 }]);
});

test("headers can be hidden and horizontal padding configured", () => {
  const table = new Table({ columns, rows: [{ name: "A", count: 2 }], showHeader: false, padding: 0 });
  assert.deepEqual(table.render(8), ["A      2"]);
  const padded = new Table({ columns, rows: [], padding: 2 });
  assert.deepEqual(padded.render(16), ["  Name       N  "]);
});

test("multiline headers and rows use maximum cell height and top alignment", () => {
  const table = new Table({
    columns: [
      { id: "a", header: "A\nB", width: 3, value: row => row.a },
      { id: "b", header: "C", width: 2, align: "right", value: row => row.b },
    ],
    rows: [{ a: "x\ny\n", b: "1" }, { a: "z", b: "2\n3" }],
    padding: 0,
  });
  assert.deepEqual(table.render(5), ["A   C", "B    ", "x   1", "y    ", "     ", "z   2", "    3"]);
});

test("normalization is applied to headers and accessor values before layout", () => {
  const table = new Table({
    columns: [{ id: "a", header: "\x1b[31mH\x1b[0m\r\nI", width: 6, value: row => row }],
    rows: ["\x1b]52;c;c2VjcmV0\x07a\tb\r\x00c", "**x**"],
    padding: 0,
  });
  assert.deepEqual(table.render(6), ["H     ", "I     ", "a    b", "c     ", "**x** "]);
});

test("zero, false and nullish cells retain literal value semantics", () => {
  const table = new Table({
    columns: [{ id: "value", header: "", width: 5, value: row => row }],
    rows: [0, false, null, undefined],
    showHeader: false,
    padding: 0,
  });
  assert.deepEqual(table.render(5), ["0    ", "false", "     ", "     "]);
});

test("narrow layouts return a bounded notice and width zero returns no lines", () => {
  const table = new Table({ columns, rows: [{ name: "too long", count: 1000 }] });
  assert.deepEqual(table.render(0), []);
  assert.deepEqual(table.render(11), ["Table needs"]);
  assert.deepEqual(table.render(1), ["T"]);
  assert.deepEqual(table.render(12), [" Name     N ", " too l  100 "]);
});

test("Unicode overflow stays width-bounded even when a wide glyph cannot fit", () => {
  for (const contentWidth of [1, 2, 3, 4, 8]) {
    const table = new Table({
      columns: [{ id: "text", header: "東京", width: contentWidth, value: row => row }],
      rows: ["東京", "👩‍💻abc", "e\u0301abcd", "long-token\n界"],
      padding: 0,
    });
    for (let available = 0; available <= 12; available++) {
      for (const line of table.render(available)) {
        assert.ok(visibleWidth(line) <= available, JSON.stringify({ line, available }));
      }
    }
    if (contentWidth === 1) {
      assert.deepEqual(table.render(1).slice(0, 2), [" ", " "]);
    }
  }
});

test("no columns produce no lines and zero rows can still render headers", () => {
  assert.deepEqual(new Table({ columns: [], rows: [1] }).render(10), []);
  assert.deepEqual(new Table({ columns, rows: [], showHeader: false }).render(12), []);
  assert.deepEqual(new Table({ columns, rows: [] }).render(12), [" Name     N "]);
});
