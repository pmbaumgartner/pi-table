import assert from "node:assert/strict";
import test from "node:test";
import { makePlainSelectTheme } from "./helpers/select-fixtures.mjs";
import { Table, SelectTable } from "../dist/index.js";

const columns = [
  { id: "a", header: "A", width: 3, priority: 1, value: () => "aaa" },
  { id: "b", header: "B", minWidth: 4, priority: 10, value: () => "bbbb" },
  { id: "c", header: "C", width: 2, priority: -1, value: () => "cc" },
];
const hidden = (table, width) => table.measure(width).hiddenColumns.map(c => c.id);

test("priority drops and restores columns at exact minima including gaps", () => {
  const table = new Table({ columns, rows: [null], padding: 2 });
  for (const [width, ids, line] of [
    [13, [], "aaa  bbbb  cc"],
    [12, ["c"], "aaa  bbbb"],
    [9, ["c"], "aaa  bbbb"],
    [8, ["a", "c"], "bbbb"],
    [4, ["a", "c"], "bbbb"],
    [9, ["c"], "aaa  bbbb"],
    [13, [], "aaa  bbbb  cc"],
  ]) {
    assert.deepEqual(hidden(table, width), ids);
    assert.equal(table.render(width)[1], line);
  }
  const info = table.measure(8);
  assert.deepEqual(info.hiddenColumns, [
    { id: "a", header: "A", label: "A" },
    { id: "c", header: "C", label: "C" },
  ]);
  info.hiddenColumns[0].header = "corrupted";
  info.hiddenColumns.push({ id: "b", header: "bad" });
  assert.deepEqual(hidden(table, 8), ["a", "c"]);
  assert.equal(table.measure(8).hiddenColumns[0].header, "A");
  assert.equal(table.getWindow(3).status, "too-narrow");
  assert.deepEqual(table.render(3), ["..."]);
});

test("hidden-column notice labels preserve compact headers and refresh after column replacement", () => {
  const columns = [
    { id: "task", header: "Task", minWidth: 4, priority: 1, value: () => "work" },
    { id: "priority", header: "P", label: "Priority", shrink: false, value: () => "1" },
  ];
  const table = new Table({ columns, rows: [null] });
  assert.deepEqual(table.render(6), ["Task P", "work 1"]);
  assert.deepEqual(table.measure(6).hiddenColumns, []);
  const info = table.measure(4);
  assert.deepEqual(info.hiddenColumns, [{ id: "priority", header: "P", label: "Priority" }]);
  assert.deepEqual(table.render(4), ["Task", "work"]);
  info.hiddenColumns[0].label = "corrupted";
  assert.equal(table.measure(4).hiddenColumns[0].label, "Priority");

  table.setColumns(columns.map(c => ({ ...c, label: undefined })));
  assert.deepEqual(table.measure(4).hiddenColumns, [{ id: "priority", header: "P", label: "P" }]);
});

test("equal priorities drop rightmost first and keep the first primary", () => {
  const table = new Table({ columns: columns.map(({ priority, ...c }) => c), rows: [] });
  assert.deepEqual(hidden(table, 11), []);
  assert.deepEqual(hidden(table, 10), ["c"]);
  assert.deepEqual(hidden(table, 8), ["c"]);
  assert.deepEqual(hidden(table, 7), ["b", "c"]);
  assert.equal(table.getWindow(2).status, "too-narrow");
  assert.deepEqual(hidden(table, 2), ["b", "c"]);
});

test("responsive metadata refreshes after column replacement and shares render caching", () => {
  let calls = 0;
  const table = new Table({
    columns: columns.map(c => ({
      ...c,
      value: () => {
        calls++;
        return c.id;
      },
    })),
    rows: [null],
  });
  assert.deepEqual(hidden(table, 4), ["a", "c"]);
  assert.equal(calls, 1, "hidden accessors are not evaluated");
  table.render(4);
  assert.equal(calls, 1, "measure and render share the width-specific cache");
  table.setColumns(columns.map(c => ({ ...c, priority: c.id === "a" ? 20 : 0 })));
  assert.deepEqual(hidden(table, 4), ["b", "c"]);
  assert.equal(table.render(4)[1], "aaa");
  assert.throws(
    () => table.setColumns([{ ...columns[0], priority: Infinity }]),
    /priority must be finite/,
  );
  assert.deepEqual(hidden(table, 4), ["b", "c"]);
});

test("border padding is recomputed after each column drop", () => {
  const table = new Table({ columns, rows: [null], padding: 1, border: "ascii" });
  assert.deepEqual(hidden(table, 19), []);
  assert.deepEqual(hidden(table, 18), ["c"]);
  assert.deepEqual(hidden(table, 14), ["c"]);
  assert.deepEqual(hidden(table, 13), ["a", "c"]);
  assert.deepEqual(table.render(8), ["+------+", "| B    |", "+------+", "| bbbb |", "+------+"]);
  assert.equal(table.getWindow(7).status, "too-narrow");
});

test("non-shrinking identity keeps content while peers shrink, hide and restore", () => {
  const table = new Table({
    columns: [
      { id: "ref", header: "Ref", shrink: false, priority: 5, overflow: "ellipsis", value: r => r },
      {
        id: "title",
        header: "Title",
        minWidth: 4,
        priority: 10,
        overflow: "ellipsis",
        value: () => "abcdefghij",
      },
      {
        id: "status",
        header: "State",
        minWidth: 3,
        priority: 0,
        overflow: "ellipsis",
        value: () => "open",
      },
    ],
    rows: ["pi-kata#95am"],
  });
  assert.deepEqual(hidden(table, 21), []);
  assert.equal(table.render(21)[1], "pi-kata#95am a... ...");
  assert.deepEqual(hidden(table, 20), ["status"]);
  assert.equal(table.render(20)[1], "pi-kata#95am abcd...");
  assert.deepEqual(hidden(table, 17), ["status"]);
  assert.equal(table.render(17)[1], "pi-kata#95am a...");
  assert.deepEqual(hidden(table, 16), ["ref", "status"]);
  assert.equal(table.getWindow(3).status, "too-narrow");
  assert.deepEqual(hidden(table, 21), []);
  assert.equal(table.render(21)[1], "pi-kata#95am a... ...");
});

test("non-shrinking natural width refreshes on row updates without replacing columns", () => {
  let calls = 0;
  const table = new Table({
    columns: [
      {
        id: "ref",
        header: "R",
        shrink: false,
        priority: 1,
        value: r => {
          calls++;
          return r;
        },
      },
      { id: "other", header: "O", width: 3, value: () => "yes" },
    ],
    rows: ["short"],
    showHeader: false,
  });
  assert.deepEqual(table.render(10), ["short yes"]);
  table.measure(10);
  assert.equal(calls, 1);
  table.setRows(["longer-ref"]);
  assert.deepEqual(hidden(table, 10), ["other"]);
  assert.deepEqual(table.render(10), ["longer-ref"]);
  assert.equal(calls, 2);
  table.setRows(["tiny"]);
  assert.deepEqual(hidden(table, 10), []);
  assert.deepEqual(table.render(10), ["tiny yes"]);
});

test("non-shrinking minima include border overhead and oversized primary uses the notice", () => {
  const table = new Table({
    columns: [
      { id: "ref", header: "Ref", shrink: false, priority: 1, value: () => "identity" },
      { id: "other", header: "O", minWidth: 2, value: () => "ok" },
    ],
    rows: [null],
    border: "ascii",
  });
  assert.deepEqual(hidden(table, 17), []);
  assert.deepEqual(hidden(table, 16), ["other"]);
  assert.deepEqual(table.render(12), [
    "+----------+",
    "| Ref      |",
    "+----------+",
    "| identity |",
    "+----------+",
  ]);
  assert.equal(table.getWindow(11).status, "too-narrow");
  assert.deepEqual(table.render(11), ["Needs wi..."]);
});

test("non-shrinking natural sizing respects maxWidth, visible multiline content and headers", () => {
  const make = options =>
    new Table({
      columns: [
        {
          id: "ref",
          header: "Long header",
          shrink: false,
          maxWidth: 6,
          overflow: "ellipsis",
          value: r => r,
        },
      ],
      rows: ["\x1b[31m界界\x1b[0m\nx"],
      ...options,
    });
  assert.deepEqual(make({}).render(6), ["Lon...", "界界  ", "x     "]);
  assert.deepEqual(make({ rows: ["abcdefghij"] }).render(6), ["Lon...", "abc..."]);
  assert.deepEqual(make({ showHeader: false }).render(4), ["界界", "x   "]);
  assert.equal(make({}).getWindow(5).status, "too-narrow");
});

test("picker hidden-column notices preserve source headers and labels across column updates and resizing", () => {
  const primary = { id: "task", header: "Task", width: 4, priority: 1, value: () => "work" };
  const detail = { id: "detail", header: "  Detail\nname  ", shrink: false, value: () => "x" };
  const table = new SelectTable({
    columns: [primary, detail],
    rows: [{ id: "row" }],
    getRowId: row => row.id,
    maxVisible: 1,
    selectTheme: makePlainSelectTheme(),
  });

  const check = (header, label, displayed) => {
    const expected = [{ id: "detail", header, label }];
    assert.deepEqual(table.measure(6).hiddenColumns, expected);
    assert.deepEqual(table.render(6), ["  Task", "→ work"]);
    const info = table.measure(6);
    info.hiddenColumns[0].header = "corrupted";
    info.hiddenColumns[0].label = "corrupted";
    info.hiddenColumns.length = 0;
    assert.deepEqual(table.measure(6).hiddenColumns, expected);
    assert.deepEqual(table.measure(40).hiddenColumns, []);
    assert.equal(table.render(40)[0], `  Task ${displayed}`);
    assert.equal(table.render(40).length, 2);
    assert.deepEqual(table.measure(6).hiddenColumns, expected);
  };

  check(detail.header, detail.header, "Detail name");
  const replacement = { ...detail, header: "  Other\nname  ", label: "  Full\ndetail  " };
  table.setColumns([primary, replacement]);
  check(replacement.header, replacement.label, "Other name");
  table.setColumns([primary, { ...replacement, label: "" }]);
  check(replacement.header, "", "Other name");
  table.setColumns([primary, { ...replacement, label: undefined }]);
  check(replacement.header, replacement.header, "Other name");
});

test("picker measurement uses the render gutter and keeps selection across resizing", () => {
  const table = new SelectTable({
    columns,
    rows: [{ id: "row" }],
    getRowId: row => row.id,
    maxVisible: 1,
    selectTheme: makePlainSelectTheme(),
  });
  assert.deepEqual(hidden(table, 13), []);
  assert.deepEqual(hidden(table, 12), ["c"]);
  assert.deepEqual(hidden(table, 10), ["c"]);
  assert.deepEqual(hidden(table, 9), ["a", "c"]);
  assert.equal(table.render(8)[1], "→ bbbb");
  assert.equal(table.getSelected().id, "row");
  assert.deepEqual(hidden(table, 13), []);
  assert.equal(table.render(13)[1], "→ aaa bbbb cc");
});
