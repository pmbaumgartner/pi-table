import assert from "node:assert/strict";
import test from "node:test";
import {
  KeybindingsManager,
  TUI_KEYBINDINGS,
  TuiAltScreen,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { SelectTable, sortRows } from "../dist/index.js";
import { assertLinesWithinWidth } from "./helpers/render-assertions.mjs";
import { makePlainSelectTheme } from "./helpers/select-fixtures.mjs";

const theme = makePlainSelectTheme();
const navigationBindings = {
  "tui.select.up": "u",
  "tui.select.down": "d",
  "tui.select.pageUp": "b",
  "tui.select.pageDown": "f",
  "tui.select.confirm": "y",
  "tui.select.cancel": "x",
};
const rows = Array.from("abcdefg", (id, index) => ({ id, name: id.repeat(index + 1) }));
const columns = [
  {
    id: "name",
    header: "Name",
    value: row => row.name,
    compare: (a, b) => a.name.localeCompare(b.name),
  },
];
const make = (options = {}) =>
  new SelectTable({
    columns,
    rows,
    getRowId: row => row.id,
    maxVisible: 3,
    selectTheme: makePlainSelectTheme(),
    keybindings: new KeybindingsManager(TUI_KEYBINDINGS),
    ...options,
  });
const plain = (picker, width = 80) => picker.render(width).map(stripTerminalSequences);
const mouse = (type, y, extra = {}) => ({
  type,
  button: type === "wheel" ? "none" : "left",
  x: 3,
  y,
  screenX: 3,
  screenY: y,
  width: 80,
  height: 20,
  shift: false,
  alt: false,
  ctrl: false,
  ...extra,
});

test("picker metadata never invokes table or selection styling after updates", () => {
  const calls = new Set();
  const record = names =>
    Object.fromEntries(
      names.map(name => [
        name,
        text => {
          calls.add(name);
          return text;
        },
      ]),
    );
  const tableTheme = record(["header", "border", "cell", "span", "emptyText"]);
  const selectTheme = record(["selectedPrefix", "selectedText", "scrollInfo", "noMatch"]);
  const picker = make({
    theme: tableTheme,
    selectTheme,
    border: "ascii",
    columns: [
      ...columns,
      { id: "rich", header: "Rich", value: row => [{ text: row.name, token: "accent" }] },
    ],
  });
  const check = () => {
    calls.clear();
    picker.measure(40);
    picker.measure(40);
    assert.equal(calls.size, 0);
    picker.render(40);
    assert.ok(calls.has("header"));
    assert.ok(calls.has("border"));
  };
  check();
  assert.ok(calls.has("cell"));
  assert.ok(calls.has("span"));
  assert.ok(calls.has("selectedPrefix"));
  assert.ok(calls.has("selectedText"));
  assert.ok(calls.has("scrollInfo"));
  picker.select("b");
  check();
  picker.setTheme(tableTheme, selectTheme);
  check();
  picker.invalidate();
  check();
  picker.setColumns(columns);
  check();
  picker.updatePresentation({ padding: 0 });
  check();
  picker.setRows([]);
  check();
  assert.ok(calls.has("emptyText"));
  assert.ok(calls.has("noMatch"));
  picker.invalidate();
  check();
});

test("component callbacks can be forwarded directly or called detached", () => {
  const items = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
  ];
  const selected = [];
  const changed = [];
  let cancelled = 0;
  const picker = make({
    rows: items,
    columns: [
      { id: "name", header: "Name", width: 6, value: row => row.name },
      { id: "id", header: "ID", label: "Identifier", width: 6, value: row => row.id },
    ],
    keybindings: new KeybindingsManager(TUI_KEYBINDINGS, navigationBindings),
    onSelect: row => selected.push(row),
    onSelectionChange: row => changed.push(row),
    onCancel: () => cancelled++,
  });
  const component = {
    render: picker.render,
    measure: picker.measure,
    handleInput: picker.handleInput,
    invalidate: picker.invalidate,
  };
  const { render, measure, handleInput, invalidate } = component;
  assert.deepEqual(component.measure(10), {
    hiddenColumns: [{ id: "id", header: "ID", label: "Identifier" }],
  });
  assert.deepEqual(measure(10), picker.measure(10));
  component.handleInput("y");
  assert.deepEqual(selected, [], "measurement does not set the confirmation guard");
  assert.deepEqual(component.render(10), picker.render(10));
  handleInput("y");
  assert.deepEqual(selected, [items[0]]);

  component.handleInput("d");
  assert.deepEqual(changed, [items[1]]);
  assert.equal(picker.getPosition().position, 2);
  measure(10);
  handleInput("y");
  assert.equal(selected.length, 1, "navigation requires a new render before confirmation");
  assert.match(render(10).join("\n"), /→ Beta/);
  component.handleInput("y");
  assert.deepEqual(selected, items);

  picker.focused = false;
  component.handleInput("u");
  handleInput("x");
  assert.equal(picker.getSelected(), items[1]);
  assert.equal(cancelled, 0);
  picker.focused = true;
  handleInput("x");
  assert.equal(cancelled, 1);

  items[1].name = "New";
  component.invalidate();
  assert.match(component.render(10).join("\n"), /→ New/);
  items[1].name = "Again";
  invalidate();
  assert.match(render(10).join("\n"), /→ Again/);
});

test("line budgets include borders, headers, empty messages and conditional position lines", () => {
  for (const border of ["none", "square", "rounded", "ascii"]) {
    for (const showHeader of [false, true]) {
      const overhead = (showHeader ? 1 : 0) + (border === "none" ? 0 : 2 + (showHeader ? 1 : 0));
      for (const total of [0, 1, 3, 7]) {
        const picker = make({
          maxVisible: undefined,
          maxHeight: 0,
          border,
          showHeader,
          rows: rows.slice(0, total),
        });
        for (let budget = 0; budget <= 13; budget++) {
          picker.setMaxHeight(budget);
          const lines = plain(picker);
          assert.ok(
            lines.length <= budget,
            `${border}, header=${showHeader}, rows=${total}, budget=${budget}`,
          );
          const minimum = overhead + 1 + (total > 1 ? 1 : 0);
          if (budget < minimum) {
            assert.deepEqual(lines, []);
          } else if (total === 0) {
            assert.match(lines.join("\n"), /No matching rows/);
          } else {
            const capacity = total <= budget - overhead ? total : budget - overhead - 1;
            assert.equal(lines.length, overhead + capacity + (capacity < total ? 1 : 0));
            picker.select(rows[total - 1].id);
            assert.ok(
              plain(picker).some(line => line.startsWith("→ ")),
              "selection stays visible at the end",
            );
            assert.equal(picker.getNavigationState().hasMoreRows, capacity < total);
          }
        }
      }
    }
  }
});

test("fill keeps the line budget across filtering, empty rows, chrome and resizing", () => {
  for (const border of ["none", "rounded"]) {
    for (const showHeader of [false, true]) {
      for (const showPosition of [false, true]) {
        const picker = make({ fill: true, maxHeight: 12, border, showHeader, showPosition });
        for (const update of [
          () => {},
          () => picker.setFilter(row => row.id === "a"),
          () => picker.setFilter(() => false),
          () => picker.setFilter(undefined),
          () => picker.setRows([]),
          () => picker.updatePresentation({ emptyText: "" }),
          () => picker.setRows(rows),
        ]) {
          update();
          assert.equal(picker.render(80).length, 12);
        }
        const overhead = (showHeader ? 1 : 0) + (border === "none" ? 0 : 2 + (showHeader ? 1 : 0));
        const minimum = overhead + 1 + (showPosition ? 1 : 0);
        picker.setMaxHeight(minimum);
        assert.equal(picker.render(80).length, minimum);
        picker.setMaxHeight(minimum - 1);
        assert.deepEqual(picker.render(80), []);
        picker.setMaxHeight(12);
        assert.deepEqual(picker.render(0), []);
        assert.equal(picker.getNavigationState().canConfirm, false);
      }
    }
  }
  assert.deepEqual(plain(make({ fill: true })), plain(make()), "no budget means no fill");
  assert.deepEqual(plain(make({ fill: false, maxHeight: 12 })), plain(make()));
});

test("fill is unstyled and leaves paging, selection, navigation and confirm guards unchanged", () => {
  const calls = [];
  const themeCalls = [];
  const style = text => (themeCalls.push(text), `\x1b[31m${text}\x1b[39m`);
  const picker = make({
    fill: true,
    maxHeight: 10,
    theme: { cell: (text, context) => (calls.push(context.row.id), style(text)) },
    selectTheme: Object.fromEntries(Object.keys(theme).map(key => [key, style])),
  });
  const reference = make({ maxHeight: 10 });
  const chosen = [];
  picker.onSelect = row => chosen.push(row);
  for (const operation of [
    () => {},
    table => table.pageDown(),
    table => table.pageUp(),
    table => table.setFilter(row => row.id === "a"),
    table => table.setRows([{ ...rows[0] }]),
    table => table.setRows([]),
  ]) {
    operation(picker);
    operation(reference);
    assert.deepEqual(picker.getNavigationState(), reference.getNavigationState());
    const before = chosen.length;
    picker.handleInput("\r");
    assert.equal(chosen.length - before, reference.getNavigationState().canConfirm ? 1 : 0);
    calls.length = 0;
    themeCalls.length = 0;
    const actual = picker.render(80);
    const expected = reference.render(80);
    const scrolls = reference.getNavigationState().hasMoreRows;
    const split = expected.length - (scrolls ? 1 : 0);
    const padding = actual.slice(split, 10 - (scrolls ? 1 : 0));
    assert.ok(padding.length > 0);
    assert.ok(
      padding.every(line => line === ""),
      "no styling or selection gutter on fill lines",
    );
    assert.ok(
      themeCalls.every(text => text !== ""),
      "fill never reaches a theme hook",
    );
    assert.deepEqual(
      calls,
      expected.slice(1, split).flatMap(line => {
        const match = line.trimEnd().match(/[a-g]+$/);
        return match ? [match[0][0]] : [];
      }),
      "cell context only exists for real rows",
    );
    if (scrolls) assert.equal(stripTerminalSequences(actual.at(-1)), expected.at(-1));
    assert.deepEqual(picker.getPosition(), reference.getPosition());
    assert.deepEqual(picker.getSelected(), reference.getSelected());
    assert.deepEqual(picker.getNavigationState(), reference.getNavigationState());
    const afterRender = chosen.length;
    picker.handleInput("\r");
    assert.equal(chosen.length - afterRender, reference.getNavigationState().canConfirm ? 1 : 0);
  }
});

test("position lines default to visible and can be hidden without losing filtered position", () => {
  const defaults = make();
  assert.equal(plain(defaults).at(-1), "  (1/7)");
  assert.deepEqual(plain(make({ showPosition: true })), plain(defaults));

  const picker = make({
    showPosition: false,
    selectTheme: makePlainSelectTheme({ scrollInfo: () => assert.fail("hidden position styling") }),
  });
  assert.deepEqual(plain(picker), plain(defaults).slice(0, -1));
  picker.select("f");
  assert.deepEqual(picker.getPosition(), { position: 6, total: 7 });
  assert.ok(plain(picker).some(line => line.startsWith("→ ffffff")));
  picker.setFilter(row => row.id !== "a");
  assert.deepEqual(picker.getPosition(), { position: 5, total: 6 });
  assert.equal(plain(picker).length, 4);
});

test("hidden position lines use no line budget and paging uses the reclaimed row", () => {
  const picker = make({ showPosition: false, maxVisible: undefined, maxHeight: 4 });
  assert.deepEqual(plain(picker), plain(make()).slice(0, -1));
  picker.pageDown();
  assert.deepEqual(picker.getPosition(), { position: 4, total: 7 });
  assert.equal(plain(picker).length, 4);
  assert.equal(picker.getNavigationState().hasMoreRows, true);
  picker.setMaxHeight(2); // Header plus one row is usable without position chrome.
  assert.equal(plain(picker).length, 2);
  assert.ok(plain(picker).some(line => line.startsWith("→ dddd")));
  assert.equal(picker.getNavigationState().canConfirm, true);
  picker.setMaxHeight(1);
  assert.deepEqual(plain(picker), []);
});

test("height resizing and filtering recalculate paging, preserve selection and honor a row cap", () => {
  const picker = make({ maxVisible: undefined, maxHeight: 5 });
  picker.pageDown(); // Header + three rows + position.
  assert.equal(picker.getSelected().id, "d");
  picker.setMaxHeight(3);
  assert.equal(picker.getSelected().id, "d");
  assert.match(plain(picker).join("\n"), /→ dddd/);
  picker.pageDown();
  assert.equal(picker.getSelected().id, "e");
  picker.setFilter(row => row.id >= "e");
  picker.setMaxHeight(4); // All three filtered rows fit: no position line needed.
  assert.equal(plain(picker).length, 4);
  assert.equal(picker.getNavigationState().hasMoreRows, false);
  picker.setMaxVisible(1);
  assert.equal(plain(picker).length, 3);
  assert.equal(picker.getNavigationState().hasMoreRows, true);
  picker.setMaxHeight(2);
  assert.deepEqual(plain(picker), []);
  picker.setMaxVisible(3); // Cannot bypass the line budget.
  assert.deepEqual(plain(picker), []);
  picker.setMaxHeight(4);
  assert.match(plain(picker).join("\n"), /→ eeeee/);
  picker.setFilter(undefined);
  assert.equal(plain(picker).length, 4);
  picker.pageDown(); // Two rows now fit, with position info reserved.
  assert.equal(picker.getSelected().id, "g");
});

test("undersized budgets disable selection input, retain state and allow cancellation", () => {
  let cancelled = 0;
  const picker = make({ maxHeight: 0, onCancel: () => cancelled++ });
  picker.onSelect = () => assert.fail("invisible confirmation");
  for (const key of ["\x1b[A", "\x1b[B", "\x1b[5~", "\x1b[6~", "\r"]) picker.handleInput(key);
  assert.equal(picker.getSelected(), rows[0]);
  assert.deepEqual(plain(picker), []);
  assert.equal(picker.getNavigationState().canConfirm, false);
  picker.handleInput("\x1b");
  assert.equal(cancelled, 1);
  picker.setMaxHeight(4);
  assert.match(plain(picker).join("\n"), /→ a/);
  for (const height of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => picker.setMaxHeight(height), /nonnegative safe integer/);
    assert.throws(() => make({ maxHeight: height }), /nonnegative safe integer/);
  }
});

test("window resizing retains selected identity and adjusts paging and filtered position", () => {
  const picker = make();
  picker.select("e");
  picker.setMaxVisible(1);
  assert.deepEqual(picker.getPosition(), { position: 5, total: 7 });
  assert.match(plain(picker).join("\n"), /→ eeeee/);
  picker.handleInput("\x1b[6~");
  assert.equal(picker.getSelected().id, "f");
  picker.setMaxVisible(5);
  assert.match(plain(picker).join("\n"), /→ ffffff/);
  picker.setFilter(row => row.id >= "e");
  assert.deepEqual(picker.getPosition(), { position: 2, total: 3 });
  picker.setFilter(() => false);
  assert.deepEqual(picker.getPosition(), { position: 0, total: 0 });
});

test("presentation updates merge, rerender and preserve filtered selection and scroll", () => {
  let changes = 0;
  const seen = [];
  const cellTheme = {
    cell: (text, { row }) => {
      seen.push(row.id);
      return text;
    },
  };
  const picker = make({ theme: cellTheme, onSelectionChange: () => changes++ });
  const prepare = table => {
    table.setFilter(row => row.id !== "a");
    table.select("f");
    table.select("e"); // Keep d/e/f in view, with selection in the middle.
  };
  prepare(picker);
  const beforeChanges = changes;
  let settings = {};
  for (const update of [
    { emptyText: "No matches" },
    { border: "ascii" },
    { padding: 2 },
    { showHeader: false },
    { expand: true },
    { border: undefined, padding: undefined, showHeader: undefined, expand: undefined },
  ]) {
    picker.render(40); // Warm the old layout cache.
    picker.updatePresentation(update);
    settings = { ...settings, ...update };
    const expected = make(settings);
    prepare(expected);
    seen.length = 0;
    assert.deepEqual(plain(picker, 40), plain(expected, 40));
    assert.deepEqual(seen, ["d", "e", "f"], "scroll offset is retained");
    assert.equal(picker.getSelected(), rows[4]);
    assert.deepEqual(picker.getPosition(), { position: 4, total: 6 });
    assert.equal(changes, beforeChanges);
  }
  picker.setRows(rows.slice());
  assert.deepEqual(picker.getPosition(), { position: 4, total: 6 }, "filter survives row updates");
});

test("empty text updates normalize lines, retain themes and restore defaults", () => {
  const calls = [];
  const picker = make({
    selectTheme: makePlainSelectTheme({ noMatch: text => (calls.push(text), text) }),
  });
  picker.setFilter(() => false);
  plain(picker);
  picker.updatePresentation({ emptyText: "No\nmatches" });
  assert.match(plain(picker).join("\n"), /No matches/);
  assert.equal(calls.at(-1), "No matches");
  picker.updatePresentation({ emptyText: "" });
  assert.deepEqual(plain(picker), ["  Name"]);
  picker.updatePresentation({ emptyText: undefined });
  assert.match(plain(picker).join("\n"), /No matching rows/);
  picker.setFilter(undefined);
  assert.equal(picker.getPosition().total, rows.length);
});

test("presentation chrome updates recalculate line budgets and keep selection visible", () => {
  const picker = make({ maxVisible: undefined, maxHeight: 7 });
  picker.select("f");
  picker.updatePresentation({ border: "square" }); // Two rows fit after chrome and the position line.
  assert.equal(plain(picker).length, 7);
  assert.match(plain(picker).join("\n"), /→.*ffffff/);
  picker.pageUp();
  assert.equal(picker.getSelected(), rows[3]);
  picker.updatePresentation({ showHeader: false }); // Four rows now fit.
  picker.pageDown();
  assert.equal(picker.getSelected(), rows[6]);
  assert.ok(plain(picker).length <= 7);
  assert.match(plain(picker).join("\n"), /→.*ggggggg/);
});

test("invalid presentation updates throw construction RangeErrors without changing state", () => {
  const picker = make();
  picker.setFilter(row => row.id !== "a");
  picker.select("f");
  const before = plain(picker);
  for (const padding of [-1, 0.5, Infinity, NaN, 10001]) {
    let constructionError;
    assert.throws(
      () => make({ padding }),
      error => {
        constructionError = error;
        return error instanceof RangeError;
      },
    );
    assert.throws(
      () => picker.updatePresentation({ padding, border: "square", showHeader: false }),
      error => error instanceof RangeError && error.message === constructionError.message,
    );
    assert.deepEqual(plain(picker), before);
    assert.equal(picker.getSelected(), rows[5]);
    assert.deepEqual(picker.getPosition(), { position: 5, total: 6 });
  }
  picker.updatePresentation({ expand: true });
  assert.match(plain(picker).join("\n"), /Name/, "rejected header setting was not committed");
  assert.ok(plain(picker).every(line => !line.includes("|")));
});

test("unbordered selection text starts immediately after the two-cell gutter", () => {
  const picker = make({ rows: [rows[0]], maxVisible: 1 });
  picker.focused = true;
  assert.deepEqual(plain(picker, 6), ["  Name", "→ a   "]);
  assert.ok(picker.render(6).every(line => visibleWidth(line) === 6));
  picker.setRows([]);
  assert.ok(plain(picker).some(line => /^ {2}No/.test(line)));
});

test("cell themes receive current selection and focus across columns, scrolling and filtering", () => {
  const contexts = [];
  const cell = (text, context) => {
    contexts.push(context);
    const color = context.selected ? (context.focused ? 36 : 33) : 31;
    return `\x1b[${color}m${text}\x1b[39m`;
  };
  const picker = make({
    columns: [columns[0], { id: "id", header: "ID", value: row => row.id }],
    maxVisible: 2,
    theme: { cell },
    selectTheme: makePlainSelectTheme({ selectedText: text => `\x1b[32m${text}\x1b[39m` }),
  });
  const check = (expectedIds, selectedId, focused) => {
    contexts.length = 0;
    const lines = picker.render(40);
    assert.deepEqual(
      contexts.map(({ row, columnId, selected, focused }) => [row.id, columnId, selected, focused]),
      expectedIds.flatMap(id =>
        ["name", "id"].map(columnId => [id, columnId, id === selectedId, focused]),
      ),
    );
    const selectedLine = lines.find(line =>
      stripTerminalSequences(line).startsWith(focused ? "→ " : "• "),
    );
    assert.ok(selectedLine, "selection remains visible without color");
    const color = focused ? 36 : 33;
    assert.equal(
      selectedLine.split(`\x1b[${color}m`).length - 1,
      2,
      "both cells carry selection color",
    );
    assertLinesWithinWidth(lines, 40);
  };
  check(["a", "b"], "a", true);
  picker.select("b"); // Same window: selection must not be cached.
  check(["a", "b"], "b", true);
  picker.select("f");
  check(["e", "f"], "f", true);
  assert.deepEqual(
    contexts.map(context => context.rowIndex),
    [4, 4, 5, 5],
  );
  picker.focused = false;
  check(["e", "f"], "f", false);
  picker.setFilter(row => row.id >= "e");
  check(["f", "g"], "f", false);
  assert.deepEqual(
    contexts.map(context => context.rowIndex),
    [1, 1, 2, 2],
  );
  picker.setRows(rows.map(row => ({ ...row })));
  picker.focused = true;
  picker.setTheme({ cell });
  check(["f", "g"], "f", true);
  picker.setFilter(() => false);
  contexts.length = 0;
  picker.render(40);
  assert.deepEqual(contexts, [], "empty messages have no cell context");
});

test("confirmation requires the current selection to have been rendered", () => {
  const updates = [
    picker => picker.setRows(rows.slice(1)),
    picker => picker.setRows(rows.map(row => ({ ...row }))), // Same IDs, new row references.
    picker => picker.setFilter(row => row.id !== "a"),
    picker => picker.select("b"),
    picker => picker.moveBy(1),
    picker => picker.pageDown(),
    picker => picker.handleInput("\x1b[B"),
  ];
  for (const update of updates) {
    const chosen = [];
    const picker = make({ onSelect: row => chosen.push(row) });
    picker.handleInput("\r");
    assert.equal(picker.getNavigationState().canConfirm, false);
    assert.deepEqual(chosen, [], "initial selection is not yet displayed");
    plain(picker);
    update(picker);
    const selected = picker.getSelected();
    assert.equal(picker.getNavigationState().canConfirm, false);
    picker.handleInput("\r");
    assert.deepEqual(chosen, [], "unrendered selection cannot be confirmed");
    assert.ok(plain(picker).some(line => line.startsWith("→ ")));
    assert.equal(picker.getNavigationState().canConfirm, true);
    picker.handleInput("\r");
    assert.deepEqual(chosen, [selected]);
  }
});

test("confirmation survives updates that retain the displayed ID and row reference", () => {
  const chosen = [];
  const picker = make({ onSelect: row => chosen.push(row) });
  plain(picker);
  picker.setRows([...rows].reverse());
  picker.setFilter(row => row.id <= "d");
  picker.select("unknown");
  picker.moveBy(0);
  assert.equal(picker.getNavigationState().canConfirm, true);
  picker.handleInput("\r");
  assert.deepEqual(chosen, [rows[0]]);
});

test("an unavailable layout pauses keyboard navigation and confirmation until rows return", () => {
  for (const shrink of [
    picker => picker.render(0),
    picker => picker.render(2), // Selection gutter leaves no table content.
    picker => picker.render(3), // Too-narrow notice is not a selected data row.
    picker => {
      picker.setMaxHeight(0);
      assert.equal(picker.getNavigationState().canConfirm, false);
      picker.handleInput("\r");
      assert.deepEqual(picker.render(80), []);
      picker.setMaxHeight(5);
    },
  ]) {
    const chosen = [];
    let cancelled = 0;
    const picker = make({
      columns: [{ ...columns[0], minWidth: 4 }],
      onSelect: row => chosen.push(row),
      onCancel: () => cancelled++,
    });
    plain(picker);
    assert.equal(picker.getNavigationState().canConfirm, true);
    shrink(picker);
    picker.measure(80); // Measuring is not rendering.
    assert.equal(picker.getSelected(), rows[0]);
    const state = picker.getNavigationState();
    assert.equal(state.canConfirm, false);
    assert.equal(state.canMoveDown, false);
    assert.equal(state.canPageDown, false);
    for (const key of ["\x1b[B", "\x1b[A", "\x1b[6~", "\x1b[5~"]) {
      picker.handleInput(key);
      assert.equal(picker.getSelected(), rows[0]);
    }
    picker.handleInput("\x1b");
    assert.equal(cancelled, 1);
    picker.handleInput("\r");
    assert.deepEqual(chosen, []);
    plain(picker);
    picker.handleInput("\r");
    assert.deepEqual(chosen, [rows[0]]);
    picker.handleInput("\x1b[B");
    assert.equal(picker.getSelected(), rows[1]);
  }
});

test("mouse press and click confirm a visible row without repainting or arming keyboard confirm", () => {
  const changes = [],
    chosen = [];
  const picker = make({
    onSelectionChange: row => changes.push(row),
    onSelect: row => chosen.push(row),
  });
  plain(picker);
  picker.focused = false;
  const { handleMouse } = picker;
  assert.deepEqual(handleMouse(mouse("press", 2)), { handled: true, focus: true });
  assert.equal(picker.getSelected(), rows[1]);
  assert.deepEqual(chosen, []);
  picker.focused = true; // The host applies the focus request.
  handleMouse(mouse("release", 2));
  assert.deepEqual(handleMouse(mouse("click", 2)), { handled: true });
  assert.deepEqual(changes, [rows[1]]);
  assert.deepEqual(chosen, [rows[1]]);
  assert.equal(picker.getNavigationState().canConfirm, false);
  picker.handleInput("\r");
  assert.deepEqual(chosen, [rows[1]], "mouse confirmation does not arm keyboard confirmation");
  plain(picker);
  picker.handleInput("\r");
  assert.deepEqual(chosen, [rows[1], rows[1]]);
});

test("mouse targets painted identities through sorting and latches the pressed row across repaint", () => {
  const chosen = [];
  const picker = make({ onSelect: row => chosen.push(row) });
  plain(picker);
  picker.setRows([...rows].reverse());
  picker.handleMouse(mouse("click", 2));
  assert.deepEqual(chosen, [rows[1]], "the painted second row is b, not the new index's f");

  picker.setRows(rows);
  picker.select("a");
  plain(picker);
  picker.handleMouse(mouse("press", 2));
  picker.setRows([rows[1], rows[0], ...rows.slice(2)]);
  assert.match(plain(picker)[2], /a/); // Now a is under the pointer, but b was pressed.
  picker.handleMouse(mouse("click", 2));
  assert.deepEqual(chosen, [rows[1], rows[1]]);

  picker.setRows(rows);
  picker.select("g");
  plain(picker);
  picker.handleMouse(mouse("click", 2));
  assert.deepEqual(
    chosen,
    [rows[1], rows[1], rows[5]],
    "scrolled hits use the painted window offset",
  );
});

test("mouse never confirms replaced or filtered-out painted entries", () => {
  for (const update of [
    picker => picker.setRows(rows.map(row => ({ ...row }))),
    picker => picker.setFilter(row => row.id !== "b"),
  ]) {
    const chosen = [];
    const picker = make({ onSelect: row => chosen.push(row) });
    plain(picker);
    picker.handleMouse(mouse("press", 2));
    update(picker);
    picker.handleMouse(mouse("click", 2));
    assert.deepEqual(chosen, []);
    picker.handleMouse(mouse("click", 2));
    assert.deepEqual(chosen, [], "a standalone click must also reject stale painted entries");
  }
  const chosen = [];
  const picker = make({ onSelect: row => chosen.push(row) });
  plain(picker);
  picker.handleMouse(mouse("press", 2));
  picker.render(0); // A temporary blank frame must not forget which identity was pressed.
  picker.setRows(rows.map(row => ({ ...row })));
  plain(picker);
  picker.handleMouse(mouse("click", 2));
  assert.deepEqual(chosen, [], "a repaint must not substitute the pressed row's replacement");
});

test("rejected mouse presses cannot retarget their clicks after repaint", () => {
  const chosen = [];
  const stale = make({ onSelect: row => chosen.push(row) });
  plain(stale);
  stale.setRows(rows.map(row => ({ ...row })));
  assert.equal(stale.handleMouse(mouse("press", 2)), undefined);
  plain(stale);
  stale.handleMouse(mouse("release", 2));
  stale.handleMouse(mouse("click", 2));
  assert.deepEqual(chosen, [], "the rejected old row is not its newly painted replacement");

  const chrome = make({ onSelect: row => chosen.push(row) });
  plain(chrome);
  assert.equal(chrome.handleMouse(mouse("press", 0)), undefined);
  chrome.updatePresentation({ showHeader: false });
  plain(chrome);
  chrome.handleMouse(mouse("release", 0));
  chrome.handleMouse(mouse("click", 0));
  assert.deepEqual(
    chosen,
    [],
    "a press on the old header cannot activate a newly painted data row",
  );
});

test("mouse revalidates confirmation after synchronous selection callbacks", () => {
  for (const update of [
    picker => picker.setRows(rows.map(row => ({ ...row }))),
    picker => picker.setMaxHeight(0),
    picker => picker.render(0),
  ]) {
    const chosen = [];
    const picker = make({ onSelect: row => chosen.push(row) });
    plain(picker);
    picker.onSelectionChange = () => {
      picker.onSelectionChange = undefined;
      update(picker);
    };
    picker.handleMouse(mouse("click", 2));
    assert.deepEqual(chosen, []);
  }
});

test("mouse press recovers the targeted cleared selection; wheel starts at the first filtered row", () => {
  const chosen = [];
  const picker = make({ onRemoved: "clear", onSelect: row => chosen.push(row) });
  picker.setFilter(row => row.id !== "a");
  assert.equal(picker.getSelected(), null);
  plain(picker);
  picker.handleMouse(mouse("press", 2));
  picker.handleMouse(mouse("click", 2));
  assert.deepEqual(chosen, [rows[2]]);
  picker.setFilter(row => row.id >= "e");
  assert.equal(picker.getSelected(), null);
  plain(picker);
  assert.deepEqual(picker.handleMouse(mouse("wheel", 1, { wheelDelta: -3 })), {
    handled: true,
    render: true,
  });
  assert.equal(picker.getSelected(), rows[4]);
  assert.deepEqual(picker.handleMouse(mouse("wheel", 1, { wheelDelta: -1 })), {
    handled: true,
    render: false,
  });
  picker.handleMouse(mouse("wheel", 1, { wheelDelta: 5 }));
  assert.equal(picker.getSelected(), rows[5], "each wheel event moves exactly one row");
  picker.handleMouse(mouse("wheel", 1, { wheelDelta: 1 }));
  assert.equal(picker.getSelected(), rows[6]);
  assert.deepEqual(picker.handleMouse(mouse("wheel", 1, { wheelDelta: 1 })), {
    handled: true,
    render: false,
  });
});

test("wheel requests repaint even when selection callbacks reorder or clear rows", () => {
  const picker = make();
  plain(picker);
  picker.onSelectionChange = () => picker.setRows([rows[1], rows[0], ...rows.slice(2)]);
  assert.deepEqual(picker.handleMouse(mouse("wheel", 1, { wheelDelta: 1 })), {
    handled: true,
    render: true,
  });
  assert.equal(picker.getSelected(), rows[1]);
  assert.match(plain(picker)[1], /→.*bb/);

  const cleared = make({ onRemoved: "clear" });
  cleared.setFilter(row => row.id !== "a");
  plain(cleared);
  cleared.onSelectionChange = () => {
    cleared.onSelectionChange = undefined;
    cleared.setRows([]);
  };
  assert.deepEqual(cleared.handleMouse(mouse("wheel", 1, { wheelDelta: 1 })), {
    handled: true,
    render: true,
  });
  assert.equal(cleared.getSelected(), null);
});

test("mouse ignores header/border/position/fill lines and out-of-bounds hits", () => {
  const chosen = [];
  const picker = make({
    border: "rounded",
    maxHeight: 9,
    fill: true,
    onSelect: row => chosen.push(row),
  });
  const lines = plain(picker);
  const firstRow = lines.findIndex(line => line.startsWith("→ "));
  for (let y = 0; y < lines.length; y++) {
    if (y >= firstRow && y < firstRow + 3) continue;
    assert.equal(picker.handleMouse(mouse("press", y)), undefined);
    assert.equal(picker.handleMouse(mouse("click", y)), undefined);
  }
  for (const event of [
    mouse("click", firstRow, { x: -1 }),
    mouse("click", firstRow, { x: 80 }),
    mouse("click", -1),
    mouse("click", lines.length),
    mouse("move", firstRow + 1),
    mouse("click", firstRow + 1, { button: "right" }),
  ])
    assert.equal(picker.handleMouse(event), undefined);
  assert.deepEqual(chosen, []);
  picker.handleMouse(mouse("click", firstRow + 1));
  assert.deepEqual(chosen, [rows[1]]);
});

test("mouse hit maps clear on non-data renders and zero-capacity budgets disable stale input", () => {
  for (const hide of [
    picker => picker.render(0),
    picker => picker.render(2),
    picker => picker.render(3),
    picker => picker.setMaxHeight(0),
    picker => {
      picker.setRows([]);
      plain(picker);
    },
    picker => {
      picker.setColumns([]);
      plain(picker);
    },
  ]) {
    const chosen = [];
    const picker = make({
      columns: [{ ...columns[0], minWidth: 4 }],
      onSelect: row => chosen.push(row),
    });
    plain(picker);
    picker.handleMouse(mouse("press", 2));
    hide(picker);
    picker.handleMouse(mouse("click", 2));
    const selected = picker.getSelected();
    picker.handleMouse(mouse("wheel", 1, { wheelDelta: 1 }));
    assert.equal(picker.getSelected(), selected);
    assert.deepEqual(chosen, []);
  }
});

test("wrap, page, synchronous confirm/cancel and navigation state use injected bindings", () => {
  const changes = [],
    chosen = [];
  let cancelled = 0;
  const picker = make({
    keybindings: new KeybindingsManager(TUI_KEYBINDINGS, navigationBindings),
    onSelectionChange: row => changes.push(row),
    onSelect: row => chosen.push(row),
    onCancel: () => cancelled++,
  });
  assert.deepEqual(changes, []);
  assert.equal(picker.getSelected(), rows[0]);
  plain(picker);
  assert.deepEqual(picker.getNavigationState(), {
    canMoveUp: true,
    canMoveDown: true,
    canPageUp: false,
    canPageDown: true,
    canConfirm: true,
    hasMoreRows: true,
  });
  picker.handleInput("\x1b[B"); // Rebound default must not move.
  assert.equal(picker.getSelected(), rows[0]);
  picker.handleInput("u");
  assert.equal(picker.getSelected(), rows[6]);
  assert.equal(picker.getNavigationState().canPageDown, false);
  assert.match(plain(picker).join("\n"), /→.*ggggggg/);
  picker.handleInput("d");
  assert.equal(picker.getSelected(), rows[0]);
  picker.handleInput("f");
  assert.equal(picker.getSelected(), rows[3]);
  picker.handleInput("f");
  picker.handleInput("f");
  assert.equal(picker.getSelected(), rows[6]);
  picker.handleInput("b");
  assert.equal(picker.getSelected(), rows[3]);
  plain(picker);
  picker.handleInput("y");
  assert.deepEqual(chosen, [rows[3]], "confirm dispatches before returning");
  picker.handleInput("x");
  assert.equal(cancelled, 1);
  picker.focused = false;
  picker.handleInput("y");
  picker.handleInput("d");
  picker.handleInput("x");
  assert.equal(chosen.length, 1);
  assert.equal(cancelled, 1);
  assert.equal(picker.getNavigationState().canConfirm, false);
  assert.match(plain(picker).join("\n"), /•.*dddd/);
  assert.deepEqual(changes, [rows[6], rows[0], rows[3], rows[6], rows[3]]);
});

test("fullscreen page keys reach the focused picker instead of the transcript", t => {
  let input;
  const terminal = {
    columns: 80,
    rows: 24,
    kittyProtocolActive: false,
    start: onInput => {
      input = onInput;
    },
    stop() {},
    write() {},
    hideCursor() {},
    showCursor() {},
  };
  const tui = new TuiAltScreen(terminal);
  t.after(() => tui.stop());
  const picker = make();
  tui.addChild(picker);
  tui.setFocus(picker);
  tui.start();
  input("\x1b[6~");
  assert.equal(picker.getSelected(), rows[3]);
  input("\x1b[5~");
  assert.equal(picker.getSelected(), rows[0]);
});

test("programmatic navigation matches keyboard wrapping, clamped pages, callbacks and window", () => {
  const changes = [],
    keyboardChanges = [];
  const picker = make({ onSelectionChange: row => changes.push(row) });
  const keyboard = make({ onSelectionChange: row => keyboardChanges.push(row) });
  const moves = [
    [() => picker.moveBy(-1), "\x1b[A"],
    [() => picker.moveBy(1), "\x1b[B"],
    [() => picker.pageDown(), "\x1b[6~"],
    [() => picker.pageDown(), "\x1b[6~"],
    [() => picker.pageDown(), "\x1b[6~"],
    [() => picker.pageUp(), "\x1b[5~"],
    [() => picker.pageUp(), "\x1b[5~"],
    [() => picker.pageUp(), "\x1b[5~"],
  ];
  for (const [move, key] of moves) {
    move();
    keyboard.handleInput(key);
    assert.equal(picker.getSelected(), keyboard.getSelected());
    assert.deepEqual(changes, keyboardChanges);
    assert.deepEqual(plain(picker), plain(keyboard));
  }
  assert.deepEqual(changes, [rows[6], rows[0], rows[3], rows[6], rows[3], rows[0]]);
});

test("direct movement handles deltas, filtering, resized pages and unfocused or empty tables", () => {
  const changes = [];
  const picker = make({ onSelectionChange: row => changes.push(row) });
  picker.setFilter(row => row.id >= "c");
  picker.focused = false;
  picker.moveBy(-11);
  assert.equal(picker.getSelected(), rows[6]);
  picker.moveBy(12);
  assert.equal(picker.getSelected(), rows[3]);
  picker.moveBy(100, { wrap: false });
  assert.equal(picker.getSelected(), rows[6]);
  picker.moveBy(-100, { wrap: false });
  assert.equal(picker.getSelected(), rows[2]);
  picker.setMaxVisible(2);
  picker.pageDown();
  assert.equal(picker.getSelected(), rows[4]);
  assert.match(plain(picker).join("\n"), /• eeeee/);
  picker.pageUp();
  assert.equal(picker.getSelected(), rows[2]);
  const before = changes.length;
  picker.moveBy(0);
  picker.pageUp();
  assert.equal(changes.length, before);
  for (const delta of [NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => picker.moveBy(delta), /safe integer/);
    assert.equal(picker.getSelected(), rows[2]);
  }
  picker.setRows([rows[2]]);
  const singletonChanges = changes.length;
  picker.moveBy(1);
  picker.pageDown();
  picker.pageUp();
  assert.equal(changes.length, singletonChanges);
  picker.setRows([]);
  const emptyChanges = changes.length;
  picker.moveBy(-1);
  picker.pageUp();
  picker.pageDown();
  assert.equal(picker.getSelected(), null);
  assert.equal(changes.length, emptyChanges);
});

test("selection follows IDs through sort, replacement, filtering and defined removal neighbors", () => {
  const changes = [];
  const picker = make({ onSelectionChange: row => changes.push(row) });
  picker.select("d");
  picker.setRows(sortRows(rows, columns, { columnId: "name", direction: "descending" }));
  assert.equal(picker.getSelected(), rows[3]);
  assert.deepEqual(changes, [rows[3]], "reordering same identity is not a selection change");
  const replacement = { ...rows[3], name: "updated" };
  picker.setRows(rows.map(row => (row.id === "d" ? replacement : row)));
  assert.equal(picker.getSelected(), replacement);
  picker.setRows(rows.filter(row => row.id !== "d"));
  assert.equal(picker.getSelected(), rows[4], "next row now occupies old position");
  picker.select("g");
  picker.setRows(rows.slice(0, 3));
  assert.equal(picker.getSelected(), rows[2], "last survivor when old position is past end");
  picker.setRows(rows);
  picker.setFilter(row => row.id >= "b");
  assert.equal(picker.getSelected(), rows[2]);
  picker.setFilter(row => row.id >= "f");
  assert.equal(picker.getSelected(), rows[6]);
  picker.select("a");
  assert.equal(picker.getSelected(), rows[6], "filtered IDs cannot be selected");
  picker.setFilter(() => false);
  assert.equal(picker.getSelected(), null);
  assert.equal(picker.getNavigationState().canConfirm, false);
  picker.setFilter(undefined);
  assert.equal(picker.getSelected(), rows[0]);
  picker.setRows([]);
  picker.setRows([rows[1]]);
  assert.equal(picker.getSelected(), rows[1]);
  assert.equal(picker.getNavigationState().canMoveDown, false);
  assert.equal(changes.at(-1), rows[1]);
});

test("empty results cancel but never confirm; callbacks observe committed state and propagate errors", () => {
  const picker = make({ rows: [] });
  let cancelled = false;
  picker.onSelect = () => assert.fail("empty confirmation");
  picker.onCancel = () => {
    cancelled = true;
  };
  for (const key of ["\x1b[A", "\x1b[B", "\x1b[5~", "\x1b[6~", "\r"]) picker.handleInput(key);
  assert.equal(picker.getSelected(), null);
  picker.handleInput("\x1b");
  assert.ok(cancelled);
  picker.setRows(rows);
  picker.onSelectionChange = row => {
    assert.equal(row, picker.getSelected());
    throw new Error("callback");
  };
  assert.throws(() => picker.select("c"), /callback/);
  assert.equal(picker.getSelected(), rows[2]);
});

test("removal policies preserve surviving IDs and choose the configured fallback", () => {
  for (const onRemoved of [undefined, "neighbor", "clear"]) {
    for (const update of ["rows", "filter"]) {
      const changes = [];
      const picker = make({ onRemoved, onSelectionChange: row => changes.push(row) });
      assert.equal(picker.getSelected(), rows[0]);
      picker.select("d");
      picker.setRows([...rows].reverse());
      picker.setFilter(row => row.id !== "a");
      assert.equal(picker.getSelected(), rows[3], "surviving IDs keep selection");
      assert.deepEqual(changes, [rows[3]]);
      if (update === "rows") picker.setRows(rows.filter(row => row.id !== "d").reverse());
      else picker.setFilter(row => row.id !== "a" && row.id !== "d");
      const expected = onRemoved === "clear" ? null : rows[2];
      assert.equal(picker.getSelected(), expected);
      assert.deepEqual(changes, [rows[3], expected]);

      picker.select("b");
      picker.setRows([rows[6]]); // Old position is past the end: neighbor clamps to last row.
      assert.equal(picker.getSelected(), onRemoved === "clear" ? null : rows[6]);
    }
  }
});

test("cleared selection stays unconfirmed across updates until explicit navigation", () => {
  for (const navigate of [
    picker => picker.handleInput("\x1b[A"),
    picker => picker.handleInput("\x1b[B"),
    picker => picker.pageUp(),
    picker => picker.pageDown(),
    picker => picker.select("g"),
  ]) {
    const changes = [],
      chosen = [];
    const picker = make({
      onRemoved: "clear",
      onSelectionChange: row => {
        assert.equal(picker.getSelected(), row, "callback sees committed selection");
        changes.push(row);
      },
      onSelect: row => chosen.push(row),
    });
    picker.setRows([]);
    picker.setRows([rows[6]]);
    picker.setFilter(() => false);
    picker.setFilter(undefined);
    picker.setMaxVisible(1);
    assert.equal(picker.getSelected(), null);
    assert.deepEqual(changes, [null], "clearing emits once, updates do not reselect");
    assert.deepEqual(picker.getPosition(), { position: 0, total: 1 });
    assert.deepEqual(picker.getNavigationState(), {
      canMoveUp: true,
      canMoveDown: true,
      canPageUp: true,
      canPageDown: true,
      canConfirm: false,
      hasMoreRows: false,
    });
    assert.ok(plain(picker).every(line => !line.startsWith("→ ")));
    picker.handleInput("\r");
    assert.deepEqual(chosen, []);
    picker.moveBy(0);
    assert.equal(picker.getSelected(), null);
    navigate(picker);
    assert.equal(picker.getSelected(), rows[6]);
    assert.deepEqual(changes, [null, rows[6]]);
    plain(picker);
    picker.handleInput("\r");
    assert.deepEqual(chosen, [rows[6]]);
    picker.setRows([rows[6], rows[0]]);
    assert.equal(picker.getSelected(), rows[6]);
  }
  const initiallyEmpty = make({ rows: [], onRemoved: "clear" });
  initiallyEmpty.setRows(rows);
  assert.equal(initiallyEmpty.getSelected(), rows[0], "initial population still selects first row");
});

test("invalid ID or predicate updates preserve current rows and selection", () => {
  const picker = make();
  picker.select("b");
  const before = plain(picker);
  assert.throws(() => picker.setRows([rows[0], rows[0]]), /unique/);
  assert.throws(() => picker.setRows([{ id: "", name: "bad" }]), /nonempty/);
  assert.throws(
    () =>
      picker.setFilter(() => {
        throw new Error("predicate");
      }),
    /predicate/,
  );
  assert.equal(picker.getSelected(), rows[1]);
  assert.deepEqual(plain(picker), before);
});

test("single-line windowing uses full filtered dataset widths and survives resize", () => {
  const picker = make({ rows: [{ id: "a", name: "a\nb\r\nc" }, ...rows.slice(1)], maxVisible: 2 });
  const initial = plain(picker);
  assert.equal(initial.length, 4, "one header, two data rows and position");
  assert.match(initial[1], /a b c/);
  assert.equal(initial[0].length, 9, "offscreen longest row sets natural width");
  picker.select("g");
  for (const width of [80, 60, 12, 7, 3, 2, 1, 0, 80]) {
    const lines = picker.render(width);
    assertLinesWithinWidth(lines, width);
    assert.equal(picker.getSelected(), rows[6]);
    if (width >= 12) assert.match(lines.map(stripTerminalSequences).join("\n"), /→.*ggggggg/);
  }
  picker.setColumns([{ ...columns[0], width: 3 }]);
  assert.match(plain(picker).join("\n"), /\.\.\./);
});

test("borders, flattened headers and theme hooks align selection to a single data line", () => {
  const calls = [];
  const picker = make({
    border: "rounded",
    maxVisible: 2,
    columns: [{ ...columns[0], header: "Two\nlines" }],
    selectTheme: {
      ...theme,
      selectedPrefix: text => {
        calls.push(["prefix", text]);
        return text;
      },
      selectedText: text => {
        calls.push(["selected", text]);
        return text;
      },
      scrollInfo: text => {
        calls.push(["scroll", stripTerminalSequences(text)]);
        return text;
      },
      noMatch: text => {
        calls.push(["empty", text]);
        return text;
      },
    },
  });
  const lines = plain(picker, 60);
  assert.match(lines[1], /Two lines/);
  assert.match(lines[3], /^→ .*a/);
  assert.equal(lines.length, 7);
  assert.equal(calls.filter(([kind]) => kind === "selected").length, 1);
  assert.ok(calls.some(([kind, value]) => kind === "scroll" && value === "  (1/7)"));
  picker.setFilter(() => false);
  assert.match(plain(picker).join("\n"), /No matching rows/);
  assert.ok(calls.some(([kind]) => kind === "empty"));
  let newTheme = false;
  picker.setTheme(
    {},
    {
      ...theme,
      noMatch: text => {
        newTheme = true;
        return text;
      },
    },
  );
  picker.render(60);
  assert.ok(newTheme);
});
