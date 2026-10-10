import assert from "node:assert/strict";
import test from "node:test";
import { sortRows } from "../dist/index.js";

test("numeric sorting uses raw rows, preserves ties in both directions, and copies frozen input", () => {
  const rows = Object.freeze([
    Object.freeze({ id: "a", seconds: 10 }),
    Object.freeze({ id: "b", seconds: 2 }),
    Object.freeze({ id: "c", seconds: 10 }),
  ]);
  const columns = Object.freeze([
    Object.freeze({
      id: "time",
      header: "Time",
      value: row => `${row.seconds}s`,
      compare: (a, b) => a.seconds - b.seconds,
    }),
  ]);
  for (const [direction, expected] of [
    ["ascending", [rows[1], rows[0], rows[2]]],
    ["descending", [rows[0], rows[2], rows[1]]],
  ]) {
    const sorted = sortRows(rows, columns, { columnId: "time", direction });
    assert.notEqual(sorted, rows);
    assert.deepEqual(sorted, expected);
    assert.ok(sorted.every(row => rows.includes(row)));
  }
  assert.deepEqual(
    rows.map(row => row.id),
    ["a", "b", "c"],
  );
});

test("domain comparator orders statuses without accessing displayed values", () => {
  const rank = { Queued: 0, Running: 1, Done: 2 };
  const rows = [{ status: "Done" }, { status: "Queued" }, { status: "Running" }];
  const columns = [
    {
      id: "status",
      header: "Status",
      value: () => {
        throw new Error("display accessor must not run");
      },
      compare: (a, b) => rank[a.status] - rank[b.status],
    },
  ];
  assert.deepEqual(sortRows(rows, columns, { columnId: "status", direction: "ascending" }), [
    rows[1],
    rows[2],
    rows[0],
  ]);
  assert.deepEqual(sortRows(rows, columns, { columnId: "status", direction: "descending" }), [
    rows[0],
    rows[2],
    rows[1],
  ]);
});

test("unknown and non-sortable columns fail clearly, including with no rows", () => {
  const columns = [{ id: "name", header: "Name", value: row => row.name }];
  assert.throws(() => sortRows([], columns, { columnId: "missing", direction: "ascending" }), {
    message: 'Unknown sort column ID: "missing"',
  });
  assert.throws(() => sortRows([], columns, { columnId: "name", direction: "descending" }), {
    message: 'Sort column "name" has no comparator',
  });
});
