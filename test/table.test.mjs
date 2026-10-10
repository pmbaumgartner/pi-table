import assert from "node:assert/strict";
import test from "node:test";
import { Table } from "../dist/index.js";
import { visibleWidth } from "@earendil-works/pi-tui";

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

test("setOptions rejects invalid configuration atomically, preserving cached and uncached layouts", () => {
  let calls = 0;
  const columns = [{ id: "x", header: "H", value: () => { calls++; return "ok"; } }];
  const table = new Table({ columns, rows: [null], padding: 0, showHeader: false });
  assert.deepEqual(table.render(8), ["ok"]);
  const measurement = table.measure(8);
  for (const invalid of [
    { columns, rows: [], padding: -1, border: "ascii" },
    { columns: [{ ...columns[0], width: 0 }], rows: [], padding: 0 },
  ]) {
    assert.throws(() => table.setOptions(invalid), RangeError);
    assert.deepEqual(table.render(8), ["ok"]);
    assert.deepEqual(table.measure(8), measurement);
  }
  assert.equal(calls, 1);
  assert.deepEqual(table.render(9), ["ok"]); // Prior options survive beyond the cache.
  assert.equal(calls, 2);
});

test("setOptions refreshes reused references without mutating caller-owned data", () => {
  let text = "a";
  let calls = 0;
  const rows = Object.freeze([Object.freeze({})]);
  const columns = Object.freeze([Object.freeze({
    id: "x", header: "H", value: () => { calls++; return text; },
  })]);
  const theme = Object.freeze({ cell: segment => `\x1b[31m${segment}` });
  const options = Object.freeze({ rows, columns, theme, padding: 0, showHeader: false });
  const table = new Table(options);
  assert.equal(table.measure(2).height, 1);
  text = "abcd";
  table.setOptions(options);
  assert.equal(calls, 1); // Replacement does not render eagerly.
  assert.equal(table.measure(2).height, 2);
  assert.deepEqual(table.render(2), ["\x1b[0m\x1b[31mab\x1b[0m", "\x1b[0m\x1b[31mcd\x1b[0m"]);
  assert.equal(calls, 2);
});

test("setOptions changes presentation on the same table and keeps output width-bounded", () => {
  const columns = [{ id: "x", header: "H", value: row => row }];
  const rows = ["a", "b"];
  const table = new Table({ columns, rows, padding: 0, showHeader: false });
  assert.deepEqual(table.render(8), ["a", "b"]);
  table.setOptions({ columns, rows, border: "ascii", padding: 1, expand: true,
    showHeader: true, showRowSeparators: true });
  assert.deepEqual(table.render(8), [
    "+------+", "| H    |", "+------+", "| a    |", "+------+", "| b    |", "+------+",
  ]);
  table.setOptions({ columns, rows: [], border: "rounded", padding: 0,
    showHeader: false, emptyText: "empty" });
  assert.deepEqual(table.render(8), ["╭─────╮", "│empty│", "╰─────╯"]);
  for (const width of [0, 1, 2, 4, 8]) {
    assert.ok(table.render(width).every(line => visibleWidth(line) <= width));
    assert.equal(table.measure(width).height, table.render(width).length);
  }
});

test("setOptions omission resets defaults and removes theme, with a shallow options snapshot", () => {
  let styles = 0;
  const columns = [{ id: "x", header: "H", value: row => row }];
  const table = new Table({ columns, rows: ["a", "b"], border: "ascii", padding: 0,
    showHeader: false, showRowSeparators: true, expand: true, emptyText: "custom",
    theme: { cell: text => { styles++; return `\x1b[31m${text}`; } } });
  table.render(12);
  assert.equal(styles, 2);
  const replacement = { columns, rows: ["a", "b"] };
  table.setOptions(replacement);
  replacement.border = "ascii";
  replacement.rows = [];
  assert.deepEqual(table.render(12), [" H ", " a ", " b "]);
  assert.equal(styles, 2);
  table.setOptions({ columns, rows: [] });
  assert.deepEqual(table.render(12), [" H     ", "No rows"]);
});

test("measurement shares rendering cache and returns independent metadata", () => {
  let calls = 0;
  let styles = 0;
  const table = new Table({
    columns: [{ id: "x", header: "h", value: () => { calls++; return "abcd"; } }],
    rows: [null], padding: 0, showHeader: false,
    theme: { cell: text => { styles++; return text; } },
  });
  const measure = table.measure;
  const first = measure(2);
  assert.deepEqual(first, { height: 2, headerHeight: 0, frameHeight: 0,
    rows: [{ start: 0, end: 2 }], status: "ready" });
  first.rows[0].end = 99;
  first.rows.push({ start: 9, end: 10 });
  first.height = 99;
  assert.deepEqual(table.render(2), ["ab", "cd"]);
  assert.equal(measure(2).height, 2);
  assert.deepEqual(measure(2).rows, [{ start: 0, end: 2 }]);
  assert.deepEqual([calls, styles], [1, 2]);
  table.render(4);
  assert.equal(measure(4).height, 1);
  assert.deepEqual([calls, styles], [2, 3]);
  for (const width of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => measure(width), RangeError);
  }
  assert.equal(measure(4).height, 1);
  assert.equal(calls, 2);
});

test("measurement identifies physical header and row ranges excluding frames", () => {
  for (const border of ["none", "ascii", "simple", "rounded"]) {
    const table = new Table({
      columns: [{ id: "x", header: "H\nI", width: 2, value: row => row }],
      rows: ["abcd", "e\nf"], padding: 0, border, showRowSeparators: true,
    });
    const framed = border !== "none";
    const measurement = table.measure(10);
    assert.deepEqual(measurement, {
      height: framed ? 10 : 7, headerHeight: 2, frameHeight: framed ? 4 : 1,
      rows: framed ? [{ start: 4, end: 6 }, { start: 7, end: 9 }]
        : [{ start: 2, end: 4 }, { start: 5, end: 7 }], status: "ready",
    });
    assert.equal(measurement.height, table.render(10).length);
  }
});

test("measurement covers empty, hidden and narrow layouts", () => {
  const table = new Table({ columns: [{ id: "x", header: "H", width: 2, value: row => row }],
    rows: [], padding: 0, border: "ascii", emptyText: "none\nleft" });
  assert.deepEqual(table.measure(4), { height: 6, headerHeight: 1, frameHeight: 5, rows: [], status: "ready" });
  assert.deepEqual(table.measure(1), { height: 1, headerHeight: 0, frameHeight: 1, rows: [], status: "too-narrow" });
  assert.deepEqual(table.measure(0), { height: 0, headerHeight: 0, frameHeight: 0, rows: [], status: "hidden" });
  table.setColumns([]);
  assert.equal(table.measure(4).status, "hidden");
  const empty = new Table({ columns: [{ id: "x", header: "", value: () => "" }], rows: [],
    showHeader: false, emptyText: "", padding: 0 });
  assert.deepEqual(empty.measure(4), { height: 0, headerHeight: 0, frameHeight: 0, rows: [], status: "ready" });
});

test("measurement refreshes through setters, theme and explicit invalidation", () => {
  const rows = ["a"];
  const columns = [{ id: "x", header: "", value: row => row }];
  const table = new Table({ rows, columns, padding: 0, showHeader: false });
  assert.equal(table.measure(2).height, 1);
  rows[0] = "abcd";
  assert.equal(table.measure(2).height, 1);
  table.setRows(rows);
  assert.equal(table.measure(2).height, 2);
  columns[0].value = () => "abcdef";
  table.setColumns(columns);
  assert.equal(table.measure(2).height, 3);
  let styles = 0;
  const theme = { cell: text => { styles++; return text; } };
  table.setTheme(theme);
  assert.equal(table.measure(2).height, 3);
  table.render(2);
  assert.equal(styles, 3);
  table.setTheme(theme);
  table.measure(2);
  assert.equal(styles, 6);
  columns[0].value = () => "a";
  table.invalidate();
  assert.equal(table.measure(2).height, 1);
});
