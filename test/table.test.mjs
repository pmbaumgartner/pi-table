import assert from "node:assert/strict";
import test from "node:test";
import { Table } from "../dist/index.js";
import { assertLinesWithinWidth } from "./helpers/render-assertions.mjs";

test("only the most recent width is reused, with defensive output copies", () => {
  let values = 0;
  let styles = 0;
  const rows = Object.freeze([Object.freeze({ text: "abc" })]);
  const table = new Table({
    columns: [
      {
        id: "text",
        header: "",
        value: row => {
          values++;
          return row.text;
        },
      },
    ],
    rows,
    padding: 0,
    showHeader: false,
    theme: {
      cell: text => {
        styles++;
        return text;
      },
    },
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
  const theme = { cell: text => `\x1b[${color}m${text}\x1b[39m` };
  const table = new Table({ columns, rows, theme, padding: 0, showHeader: false });
  const styled = text => [`\x1b[${color}m${text}\x1b[39m`];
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
  const theme = Object.freeze({ cell: text => `\x1b[31m${text}\x1b[39m` });
  const nextTheme = Object.freeze({ cell: text => `\x1b[32m${text}\x1b[39m` });
  const table = new Table({ columns, rows, theme, padding: 0, showHeader: false });
  assert.deepEqual(table.render(10), ["\x1b[31mold\x1b[39m"]);
  table.setRows(nextRows);
  assert.deepEqual(table.render(10), ["\x1b[31mnext\x1b[39m"]);
  table.setColumns(nextColumns);
  assert.deepEqual(table.render(10), ["\x1b[31mfresh\x1b[39m"]);
  table.setTheme(nextTheme);
  assert.deepEqual(table.render(10), ["\x1b[32mfresh\x1b[39m"]);
  assert.deepEqual(rows, [{ text: "old", other: "new" }]);
  assert.deepEqual(nextRows, [{ text: "next", other: "fresh" }]);
});

test("failed setters and renders preserve the last successful cached result", () => {
  let calls = 0;
  let fail = false;
  const table = new Table({
    columns: [
      {
        id: "text",
        header: "",
        value: () => {
          calls++;
          if (fail) throw new Error("accessor failed");
          return "ok";
        },
      },
    ],
    rows: [null],
    padding: 0,
    showHeader: false,
  });
  assert.deepEqual(table.render(4), ["ok"]);
  assert.throws(
    () => table.setColumns([{ id: "bad", header: "", width: 0, value: () => "bad" }]),
    RangeError,
  );
  for (const width of [-1, NaN, Infinity, 1.5])
    assert.throws(() => table.render(width), RangeError);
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

test("replaceOptions rejects invalid configuration atomically, preserving cached and uncached layouts", () => {
  let calls = 0;
  const columns = [
    {
      id: "x",
      header: "H",
      value: () => {
        calls++;
        return "ok";
      },
    },
  ];
  const table = new Table({ columns, rows: [null], padding: 0, showHeader: false });
  assert.deepEqual(table.render(8), ["ok"]);
  const window = table.getWindow(8);
  for (const invalid of [
    { columns, rows: [], padding: -1, border: "ascii" },
    { columns: [{ ...columns[0], width: 0 }], rows: [], padding: 0 },
  ]) {
    assert.throws(() => table.replaceOptions(invalid), RangeError);
    assert.deepEqual(table.render(8), ["ok"]);
    assert.deepEqual(table.getWindow(8), window);
  }
  assert.equal(calls, 1);
  assert.deepEqual(table.render(9), ["ok"]); // Prior options survive beyond the cache.
  assert.equal(calls, 2);
});

test("replaceOptions refreshes reused references without mutating caller-owned data", () => {
  let text = "a";
  let calls = 0;
  const rows = Object.freeze([Object.freeze({})]);
  const columns = Object.freeze([
    Object.freeze({
      id: "x",
      header: "H",
      value: () => {
        calls++;
        return text;
      },
    }),
  ]);
  const theme = Object.freeze({ cell: segment => `\x1b[31m${segment}\x1b[39m` });
  const options = Object.freeze({ rows, columns, theme, padding: 0, showHeader: false });
  const table = new Table(options);
  assert.equal(table.render(2).length, 1);
  text = "abcd";
  table.replaceOptions(options);
  assert.equal(calls, 1); // Replacement does not render eagerly.
  assert.equal(table.render(2).length, 2);
  assert.deepEqual(table.render(2), ["\x1b[31mab\x1b[39m", "\x1b[31mcd\x1b[39m"]);
  assert.equal(calls, 2);
});

test("replaceOptions changes presentation on the same table and keeps output width-bounded", () => {
  const columns = [{ id: "x", header: "H", value: row => row }];
  const rows = ["a", "b"];
  const table = new Table({ columns, rows, padding: 0, showHeader: false });
  assert.deepEqual(table.render(8), ["a", "b"]);
  table.replaceOptions({
    columns,
    rows,
    border: "ascii",
    padding: 1,
    expand: true,
    showHeader: true,
    showRowSeparators: true,
  });
  assert.deepEqual(table.render(8), [
    "+------+",
    "| H    |",
    "+------+",
    "| a    |",
    "+------+",
    "| b    |",
    "+------+",
  ]);
  table.replaceOptions({
    columns,
    rows: [],
    border: "rounded",
    padding: 0,
    showHeader: false,
    emptyText: "empty",
  });
  assert.deepEqual(table.render(8), ["╭─────╮", "│empty│", "╰─────╯"]);
  for (const width of [0, 1, 2, 4, 8]) {
    assertLinesWithinWidth(table.render(width), width);
  }
});

test("replaceOptions omission resets defaults and removes theme, with a shallow options snapshot", () => {
  let styles = 0;
  const columns = [{ id: "x", header: "H", value: row => row }];
  const table = new Table({
    columns,
    rows: ["a", "b"],
    border: "ascii",
    padding: 0,
    showHeader: false,
    showRowSeparators: true,
    expand: true,
    emptyText: "custom",
    theme: {
      cell: text => {
        styles++;
        return `\x1b[31m${text}\x1b[39m`;
      },
    },
  });
  table.render(12);
  assert.equal(styles, 2);
  const replacement = { columns, rows: ["a", "b"] };
  table.replaceOptions(replacement);
  replacement.border = "ascii";
  replacement.rows = [];
  assert.deepEqual(table.render(12), ["H", "a", "b"]);
  assert.equal(styles, 2);
  table.replaceOptions({ columns, rows: [] });
  assert.deepEqual(table.render(12), ["H      ", "No rows"]);
});

test("rendering refreshes through setters, theme and explicit invalidation", () => {
  const rows = ["a"];
  const columns = [{ id: "x", header: "", value: row => row }];
  const table = new Table({ rows, columns, padding: 0, showHeader: false });
  assert.equal(table.render(2).length, 1);
  rows[0] = "abcd";
  assert.equal(table.render(2).length, 1);
  table.setRows(rows);
  assert.equal(table.render(2).length, 2);
  columns[0].value = () => "abcdef";
  table.setColumns(columns);
  assert.equal(table.render(2).length, 3);
  let styles = 0;
  const theme = {
    cell: text => {
      styles++;
      return text;
    },
  };
  table.setTheme(theme);
  assert.equal(table.render(2).length, 3);
  table.render(2);
  assert.equal(styles, 3);
  table.setTheme(theme);
  table.render(2);
  assert.equal(styles, 6);
  columns[0].value = () => "a";
  table.invalidate();
  assert.equal(table.render(2).length, 1);
});

test("window bounds clamp to dataset rows and metadata is defensive", () => {
  const table = new Table({
    columns: [{ id: "x", header: "", value: row => row }],
    rows: ["a", "b", "c", "d"],
    padding: 0,
    showHeader: false,
    window: { offset: 1, maxHeight: 2 },
  });
  const getWindow = table.getWindow;
  assert.deepEqual(table.render(8), ["b", "c"]);
  const info = getWindow(8);
  assert.deepEqual(info, { start: 1, end: 3, total: 4, status: "ready" });
  info.start = 99;
  assert.equal(getWindow(8).start, 1);
  table.setWindow({ offset: 99, maxHeight: 2 });
  assert.deepEqual(table.render(8), ["d"]);
  assert.deepEqual(getWindow(8), { start: 3, end: 4, total: 4, status: "ready" });
  table.setWindow({ offset: 2, maxHeight: 0 });
  assert.deepEqual(table.render(8), []);
  assert.deepEqual(getWindow(8), { start: 2, end: 2, total: 4, status: "ready" });
  table.setWindow(undefined);
  assert.deepEqual(table.render(8), ["a", "b", "c", "d"]);
  table.setRows([]);
  assert.deepEqual(getWindow(8), { start: 0, end: 0, total: 0, status: "ready" });
});

test("window budget includes multiline headers, complete rows, separators and borders", () => {
  for (const border of ["none", "ascii", "square", "rounded"]) {
    const framed = border !== "none";
    const overhead = framed ? 5 : 2;
    const table = new Table({
      columns: [{ id: "x", header: "H\nI", width: 2, value: row => row }],
      rows: ["abcd", "e\nf"],
      padding: 0,
      border,
      showRowSeparators: true,
    });
    const full = table.render(10);
    assert.equal(full.length, overhead + 5);
    table.setWindow({ offset: 0, maxHeight: overhead + 4 });
    assert.equal(table.getWindow(10).end, 1);
    const one = table.render(10);
    assert.equal(one.length, overhead + 2);
    assert.deepEqual(one, framed ? [...full.slice(0, 6), full.at(-1)] : full.slice(0, 4));
    table.setWindow({ offset: 0, maxHeight: overhead + 5 });
    assert.deepEqual(table.render(10), full);
    assert.equal(table.getWindow(10).end, 2);
    table.setWindow({ offset: 0, maxHeight: overhead - 1 });
    assert.deepEqual(table.render(10), []);
    assert.equal(table.getWindow(10).end, 0);
  }
});

test("keepVisible scrolls minimally in both directions and never clips oversized targets", () => {
  const table = new Table({
    columns: [{ id: "x", header: "", value: row => row }],
    rows: ["a", "b", "c", "d", "e", "f\ng\nh\ni"],
    padding: 0,
    showHeader: false,
  });
  for (const [offset, keepVisible, start, end] of [
    [0, 2, 0, 3],
    [0, 3, 1, 4],
    [3, 1, 1, 4],
    [1, 2, 1, 4],
    [0, 5, 5, 5],
  ]) {
    table.setWindow({ offset, maxHeight: 3, keepVisible });
    assert.deepEqual(table.getWindow(10), { start, end, total: 6, status: "ready" });
    assert.equal(table.render(10).length, end - start);
  }
});

test("metadata queries never style and share whole-row responsive geometry with render", () => {
  const calls = new Set();
  const theme = Object.fromEntries(
    ["header", "border", "cell", "span", "emptyText"].map(hook => [
      hook,
      text => {
        calls.add(hook);
        return `\x1b[32m${text}\x1b[39m`;
      },
    ]),
  );
  const columns = [
    { id: "plain", header: "Plain", width: 5, value: row => row.text },
    { id: "rich", header: "Rich", width: 5, value: row => [{ text: row.text, token: "accent" }] },
    { id: "extra", header: "Extra\nheader", label: "Details", width: 8, value: row => row.text },
  ];
  let options = {
    columns,
    rows: [{ text: "a\nb" }, { text: "c" }, { text: "d\ne" }],
    theme,
    border: "ascii",
    padding: 0,
    window: { offset: 0, maxHeight: 8, keepVisible: 2 },
  };
  const table = new Table(options);
  const check = width => {
    calls.clear();
    const measurement = table.measure(width);
    const bounds = table.getWindow(width);
    assert.deepEqual(table.measure(width), measurement);
    assert.deepEqual(table.getWindow(width), bounds);
    assert.equal(calls.size, 0);
    measurement.hiddenColumns.forEach(column => {
      column.header = "mutated";
    });
    bounds.end = -1;
    const direct = new Table(options);
    assert.deepEqual(table.render(width), direct.render(width));
    assert.deepEqual(table.measure(width), direct.measure(width));
    assert.deepEqual(table.getWindow(width), direct.getWindow(width));
    assert.ok(calls.has("header"));
    assert.ok(calls.has("border"));
    calls.clear();
    table.measure(width);
    table.getWindow(width);
    assert.equal(calls.size, 0);
  };
  check(30);
  check(14);
  assert.deepEqual(table.measure(14).hiddenColumns, [
    { id: "extra", header: "Extra\nheader", label: "Details" },
  ]);
  options = { ...options, window: { offset: 1, maxHeight: 7 } };
  table.setWindow(options.window);
  check(14);
  options = { ...options, theme: { ...theme } };
  table.setTheme(options.theme);
  check(14);
  table.invalidate();
  check(14);
  options.rows[1].text = "updated";
  table.invalidate();
  check(14);
  options = { ...options, columns: columns.slice(0, 2) };
  table.setColumns(options.columns);
  check(14);
  // Both scalar and rich styling remain render-only.
  table.invalidate();
  calls.clear();
  table.measure(14);
  assert.equal(calls.size, 0);
  table.render(14);
  assert.ok(calls.has("cell"));
  assert.ok(calls.has("span"));
  options = { ...options, rows: [] };
  table.setRows([]);
  check(14);
  table.invalidate();
  calls.clear();
  table.getWindow(14);
  table.measure(14);
  assert.equal(calls.size, 0);
  table.render(14);
  assert.ok(calls.has("emptyText"));
  options = { ...options, emptyText: "Nothing", padding: 1 };
  table.replaceOptions(options);
  check(20);
});

test("offscreen rows determine stable widths and window/theme changes reuse accessors", () => {
  let calls = 0;
  const contexts = [];
  const rows = ["a", "bb", "longest"];
  const table = new Table({
    columns: [
      {
        id: "x",
        header: "",
        value: row => {
          calls++;
          return row;
        },
      },
    ],
    rows,
    padding: 0,
    showHeader: false,
    window: { offset: 0, maxHeight: 1 },
    theme: {
      cell: (text, context) => {
        contexts.push(context);
        return text;
      },
    },
  });
  table.measure(12);
  assert.deepEqual(table.getWindow(12), { start: 0, end: 1, total: 3, status: "ready" });
  assert.equal(calls, 3);
  assert.deepEqual(contexts, []);
  assert.deepEqual(table.render(12), ["a      "]);
  assert.equal(calls, 3);
  contexts.length = 0;
  table.setWindow({ offset: 1, maxHeight: 1 });
  table.measure(12);
  assert.equal(table.getWindow(12).start, 1);
  assert.equal(calls, 3);
  assert.deepEqual(contexts, []);
  assert.deepEqual(table.render(12), ["bb     "]);
  assert.deepEqual(contexts, [{ row: rows[1], rowIndex: 1, columnId: "x" }]);
  table.setWindow({ offset: 2, maxHeight: 1 });
  assert.deepEqual(table.render(12), ["longest"]);
  assert.equal(calls, 3);
  contexts.length = 0;
  table.setTheme({
    cell: (text, context) => {
      contexts.push(context);
      return `\x1b[32m${text}\x1b[39m`;
    },
  });
  table.measure(12);
  assert.equal(table.getWindow(12).start, 2);
  assert.equal(calls, 3);
  assert.deepEqual(contexts, []);
  assert.deepEqual(table.render(12), ["\x1b[32mlongest\x1b[39m"]);
  assert.deepEqual(contexts, [{ row: rows[2], rowIndex: 2, columnId: "x" }]);
  assert.equal(calls, 3);
});

test("window options are snapshotted and invalid replacements preserve output", () => {
  const window = { offset: 1, maxHeight: 1 };
  const options = {
    columns: [{ id: "x", header: "", value: row => row }],
    rows: ["a", "b"],
    padding: 0,
    showHeader: false,
    window,
  };
  const table = new Table(options);
  window.offset = 0;
  assert.deepEqual(table.render(8), ["b"]);
  for (const invalid of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    for (const field of ["offset", "maxHeight", "keepVisible"]) {
      const replacement = { offset: 0, maxHeight: 1, [field]: invalid };
      assert.throws(() => table.setWindow(replacement), RangeError);
      assert.throws(() => table.replaceOptions({ ...options, window: replacement }), RangeError);
      assert.deepEqual(table.render(8), ["b"]);
    }
  }
  const next = { offset: 0, maxHeight: 1 };
  table.setWindow(next);
  next.offset = 1;
  assert.deepEqual(table.render(8), ["a"]);
  table.replaceOptions({ ...options, window: undefined });
  assert.deepEqual(table.render(8), ["a", "b"]);
});
