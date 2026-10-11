import assert from "node:assert/strict";
import test from "node:test";
import { RowSelectionController } from "../dist/index.js";

const rows = Object.freeze([
  Object.freeze({ id: "a" }),
  Object.freeze({ id: "b" }),
  Object.freeze({ id: "c" }),
]);
function setup(input = rows) {
  const events = [];
  const selection = new RowSelectionController({
    rows: input,
    getRowId: row => row.id,
    onSelectionChange: event => events.push(event),
  });
  return { selection, events };
}

test("initial selection, navigation endpoints, clamping, clearing and empty rows", () => {
  const { selection: s, events } = setup();
  assert.equal(s.getSelected(), null);
  assert.deepEqual(events, []);
  s.move("next");
  assert.deepEqual(s.getSelected(), { id: "a", row: rows[0], rowIndex: 0 });
  s.move("previous");
  s.first();
  assert.equal(events.length, 1);
  s.move("next");
  assert.equal(s.getSelected().id, "b");
  s.last();
  s.move("next");
  assert.equal(events.length, 3);
  s.select(null);
  s.select(null);
  s.move("previous");
  assert.equal(s.getSelected().id, "c");
  s.first();
  assert.equal(s.getSelected().id, "a");
  assert.deepEqual(
    events.map(e => e.reason),
    ["navigation", "navigation", "navigation", "programmatic", "navigation", "navigation"],
  );
  s.setRows([]);
  const count = events.length;
  s.move("next");
  s.move("previous");
  s.first();
  s.last();
  s.select(null);
  s.setRows([]);
  assert.equal(s.getSelected(), null);
  assert.equal(events.length, count);
});

test("rows reconcile identity, index and references without restoring removed IDs", () => {
  const { selection: s, events } = setup();
  s.select("b");
  s.setRows([rows[1], rows[0], rows[2]]);
  assert.deepEqual(events.at(-1), {
    previous: { id: "b", row: rows[1], rowIndex: 1 },
    current: { id: "b", row: rows[1], rowIndex: 0 },
    reason: "rows",
  });
  const replacement = { id: "b", value: 1 };
  s.setRows([replacement, rows[0]]);
  assert.equal(s.getSelected().row, replacement);
  assert.equal(events.length, 3);
  replacement.value = 2;
  s.setRows([replacement, { id: "other" }]);
  s.select("b");
  s.first();
  assert.equal(events.length, 3);
  s.setRows([rows[0]]);
  assert.equal(s.getSelected(), null);
  assert.equal(events.at(-1).reason, "rows");
  s.setRows(rows);
  assert.equal(s.getSelected(), null);
  assert.equal(events.length, 4);
  s.move("next");
  assert.equal(s.getSelected().id, "a");
  s.setRows([]);
  s.setRows(rows);
  s.move("previous");
  assert.equal(s.getSelected().id, "c");
});

test("invalid IDs, duplicate IDs and throwing accessors fail atomically", () => {
  const error = new Error("accessor failed");
  const getRowId = row => {
    if (row.fail) throw error;
    return row.id;
  };
  const events = [];
  const s = new RowSelectionController({ rows, getRowId, onSelectionChange: e => events.push(e) });
  s.select("b");
  for (const invalid of [
    [{ id: "ok" }, { id: "" }],
    [{ id: 1 }],
    [{ id: null }],
    [{ id: "a" }, { id: "a" }],
    [{ id: "ok" }, { fail: true }],
  ]) {
    assert.throws(() => new RowSelectionController({ rows: invalid, getRowId }));
    assert.throws(() => s.setRows(invalid));
    assert.deepEqual(s.getSelected(), { id: "b", row: rows[1], rowIndex: 1 });
    assert.equal(events.length, 1);
  }
  assert.throws(() => s.select("missing"));
  assert.equal(events.length, 1);
  s.move("next");
  assert.equal(s.getSelected().row, rows[2]);
});

test("order and IDs are snapshotted, descriptors are fresh, domain references retained", () => {
  const a = { id: "a" },
    b = { id: "b" };
  const input = [a, b];
  const { selection: s, events } = setup(input);
  input.reverse();
  a.id = "changed";
  s.first();
  const captured = s.getSelected();
  assert.deepEqual(captured, { id: "a", row: a, rowIndex: 0 });
  assert.notEqual(captured, s.getSelected());
  assert.notEqual(events[0].current, captured);
  captured.id = "tampered";
  captured.rowIndex = 99;
  events[0].current.id = "tampered event";
  s.move("next");
  assert.deepEqual(events[1].previous, { id: "a", row: a, rowIndex: 0 });
  events[1].previous.id = "tampered previous";
  assert.equal(s.getSelected().id, "b");
  s.setRows(input);
  input.length = 0;
  s.last();
  assert.deepEqual(s.getSelected(), { id: "changed", row: a, rowIndex: 1 });
});

test("callbacks observe committed state and exceptions do not roll back", () => {
  const error = new Error("callback failed");
  let s;
  const observed = [];
  s = new RowSelectionController({
    rows,
    getRowId: row => row.id,
    onSelectionChange: event => {
      assert.deepEqual(s.getSelected(), event.current);
      observed.push(event);
      throw error;
    },
  });
  assert.throws(
    () => s.select("b"),
    e => e === error,
  );
  assert.equal(s.getSelected().id, "b");
  s.select("b");
  assert.throws(
    () => s.setRows([rows[1]]),
    e => e === error,
  );
  assert.equal(s.getSelected().rowIndex, 0);
  s.last();
  assert.throws(
    () => s.setRows([rows[0]]),
    e => e === error,
  );
  assert.equal(s.getSelected(), null);
  assert.throws(
    () => s.first(),
    e => e === error,
  );
  assert.equal(s.getSelected().id, "a");
  assert.deepEqual(
    observed.map(e => e.reason),
    ["programmatic", "rows", "rows", "navigation"],
  );
});

test("NaN domain rows remain unchanged across repeated selection, navigation and rows updates", () => {
  const events = [];
  const s = new RowSelectionController({
    rows: [NaN],
    getRowId: () => "nan",
    onSelectionChange: event => events.push(event),
  });
  s.first();
  s.first();
  s.last();
  s.select("nan");
  s.move("next");
  s.move("previous");
  s.setRows([NaN]);
  assert.equal(events.length, 1);
  assert.deepEqual(s.getSelected(), { id: "nan", row: NaN, rowIndex: 0 });
});
