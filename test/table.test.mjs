import assert from "node:assert/strict";
import test from "node:test";
import { Table } from "../dist/index.js";

test("only the most recent width is reused, with defensive output copies", () => {
  let values = 0;
  let styles = 0;
  const rows = Object.freeze([Object.freeze({ text: "abc" })]);
  const table = new Table({
    columns: [{ id: "text", header: "", value: row => { values++; return row.text; } }],
    rows, padding: 0, showHeader: false,
    theme: { cell: text => { styles++; return text; } },
  });
  const render = table.render;
  const first = render(3);
  assert.deepEqual(first, ["abc"]);
  first[0] = "corrupted";
  first.push("extra");
  assert.deepEqual(render(3), ["abc"]);
  assert.deepEqual([values, styles], [1, 1]);
  assert.deepEqual(render(2), ["ab", "c "]);
  assert.deepEqual([values, styles], [2, 3]);
  assert.deepEqual(render(3), ["abc"]);
  assert.deepEqual([values, styles], [3, 4]);
  assert.deepEqual(rows, [{ text: "abc" }]);
});

test("setters and explicit invalidation refresh external dependencies, even with identical references", () => {
  const rows = [{ text: "a" }];
  let suffix = "";
  let color = 31;
  const columns = [{ id: "text", header: "", value: row => row.text + suffix }];
  const theme = { cell: text => `\x1b[${color}m${text}` };
  const table = new Table({ columns, rows, theme, padding: 0, showHeader: false });
  const styled = text => [`\x1b[0m\x1b[${color}m${text}\x1b[0m`];
  assert.deepEqual(table.render(10), styled("a"));
  rows[0].text = "b";
  table.setRows(rows);
  assert.deepEqual(table.render(10), styled("b"));
  suffix = "!";
  table.setColumns(columns);
  assert.deepEqual(table.render(10), styled("b!"));
  color = 32;
  table.setTheme(theme);
  assert.deepEqual(table.render(10), styled("b!"));
  rows[0].text = "c";
  suffix = "?";
  color = 33;
  const invalidate = table.invalidate;
  invalidate();
  assert.deepEqual(table.render(10), styled("c?"));
});

test("replacing rows, columns and theme rebuilds output without mutating caller data", () => {
  const rows = Object.freeze([Object.freeze({ text: "old", other: "new" })]);
  const nextRows = Object.freeze([Object.freeze({ text: "next", other: "fresh" })]);
  const columns = Object.freeze([
    Object.freeze({ id: "text", header: "", value: row => row.text }),
  ]);
  const nextColumns = Object.freeze([
    Object.freeze({ id: "other", header: "", value: row => row.other }),
  ]);
  const theme = Object.freeze({ cell: text => `\x1b[31m${text}` });
  const nextTheme = Object.freeze({ cell: text => `\x1b[32m${text}` });
  const table = new Table({ columns, rows, theme, padding: 0, showHeader: false });
  assert.deepEqual(table.render(10), ["\x1b[0m\x1b[31mold\x1b[0m"]);
  table.setRows(nextRows);
  assert.deepEqual(table.render(10), ["\x1b[0m\x1b[31mnext\x1b[0m"]);
  table.setColumns(nextColumns);
  assert.deepEqual(table.render(10), ["\x1b[0m\x1b[31mfresh\x1b[0m"]);
  table.setTheme(nextTheme);
  assert.deepEqual(table.render(10), ["\x1b[0m\x1b[32mfresh\x1b[0m"]);
  assert.deepEqual(rows, [{ text: "old", other: "new" }]);
  assert.deepEqual(nextRows, [{ text: "next", other: "fresh" }]);
});

test("failed setters and renders preserve the last successful cached result", () => {
  let calls = 0;
  let fail = false;
  const table = new Table({
    columns: [{ id: "text", header: "", value: () => {
      calls++;
      if (fail) throw new Error("accessor failed");
      return "ok";
    } }],
    rows: [null], padding: 0, showHeader: false,
  });
  assert.deepEqual(table.render(4), ["ok"]);
  assert.throws(() => table.setColumns([{ id: "bad", header: "", width: 0, value: () => "bad" }]), RangeError);
  for (const width of [-1, NaN, Infinity, 1.5]) assert.throws(() => table.render(width), RangeError);
  assert.deepEqual(table.render(4), ["ok"]);
  assert.equal(calls, 1);
  fail = true;
  assert.throws(() => table.render(5), /accessor failed/);
  assert.deepEqual(table.render(4), ["ok"]);
  assert.equal(calls, 2);
  fail = false;
  assert.deepEqual(table.render(5), ["ok"]);
  assert.equal(calls, 3);
});
