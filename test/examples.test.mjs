import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import {
  KeybindingsManager,
  TUI_KEYBINDINGS,
  stripTerminalSequences,
  visibleWidth,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { Table } from "../dist/index.js";

const jiti = createJiti(import.meta.url, {
  alias: { "@local/pi-table": new URL("../dist/index.js", import.meta.url).pathname },
});
const { default: packedExample } = await jiti.import(
  "../examples/packed-consumer/updating-table.ts",
);
const { default: widgetExample } = await jiti.import("../examples/widget.ts");
const {
  default: screenExample,
  createTaskPicker,
  screenTasks,
} = await jiti.import("../examples/custom-screen.ts");
const { taskTheme, createTaskTable, taskTableView, taskColumnLayout } = await jiti.import(
  "../examples/task-table.ts",
);
const { fitTablePages } = await jiti.import("../examples/height-paging.ts");
const plainTheme = { style: text => text, fg: (_color, text) => text };
const text = component => component.render(80).map(stripTerminalSequences).join("\n");

function checkResponsive(component, primary) {
  // Cross both boundaries down and back; headers must recover with the rows.
  for (const width of [
    200, 80, 60, 49, 48, 47, 41, 40, 39, 20, 9, 0, 39, 40, 41, 47, 48, 49, 200,
  ]) {
    const lines = component.render(width);
    assert.ok(
      lines.every(line => visibleWidth(line) <= width),
      `bounded at ${width}`,
    );
    const plain = lines.map(stripTerminalSequences).join("\n");
    if (width >= 10) {
      assert.match(plain, primary);
      assert.doesNotMatch(plain, /Needs width \d+/);
      const header = lines
        .map(stripTerminalSequences)
        .find(line => /\bTask\b/.test(line) && !/inspection/.test(line));
      assert.ok(header);
      assert.equal(/\bStatus\b/.test(header), width >= 40);
      assert.equal(/\bTime\b/.test(header), width >= 48);
    } else if (width === 0) assert.deepEqual(lines, []);
    else assert.match(plain, /^Needs/m);
  }
}

test("task column layouts describe omitted fields and restore stable columns on growth", () => {
  const full = taskColumnLayout(80);
  const view = taskTableView(createTaskTable());
  for (const [width, hidden] of [
    [100, []],
    [49, []],
    [48, []],
    [47, ["Time"]],
    [41, ["Time"]],
    [40, ["Time"]],
    [39, ["Status", "Time"]],
    [20, ["Status", "Time"]],
    [39, ["Status", "Time"]],
    [40, ["Time"]],
    [41, ["Time"]],
    [47, ["Time"]],
    [48, []],
    [49, []],
  ]) {
    const layout = taskColumnLayout(width);
    assert.deepEqual(layout.hiddenLabels, hidden);
    assert.deepEqual(
      full.columns.filter(column => !layout.columns.includes(column)).map(column => column.header),
      hidden,
    );
    assert.equal(
      taskColumnLayout(width >= 48 ? 120 : width >= 40 ? 44 : 30),
      layout,
      "same column layout retains its identity",
    );
    const output = view.render(width).map(stripTerminalSequences).join("\n");
    assert.equal(/Running/.test(output), !hidden.includes("Status"));
    assert.equal(/0s/.test(output), !hidden.includes("Time"));
    const notice = view
      .render(width)
      .map(stripTerminalSequences)
      .filter(line => line.startsWith("Hidden:"));
    assert.deepEqual(
      notice,
      hidden.length
        ? [
            stripTerminalSequences(
              truncateToWidth(`Hidden: ${hidden.join(" · ")} · widen to show`, width),
            ),
          ]
        : [],
    );
  }
  assert.equal(taskColumnLayout(100), full, "growth restores the original column layout");
});

test("task boundary layouts retain readable ordinary and multiline names with or without gutter", () => {
  const rows = [
    { id: "build", name: "Build terminal table", status: "Running", seconds: 12 },
    {
      id: "staging",
      name: "Compare staging deployment reports\nCheck database migration",
      status: "Queued",
      seconds: 123456,
    },
    { id: "production", name: "Compare production deployment reports", status: "Done", seconds: 4 },
  ];
  for (const gutter of [false, true]) {
    const cells = new Map();
    const table = createTaskTable({
      cell: (value, { row, columnId }) => {
        if (columnId === "name") cells.get(row.id).push(value);
        return value;
      },
    });
    table.setRows(rows);
    if (gutter) table.setSelection({ rowIndex: 1, focused: true });
    for (const width of [49, 48, 47, 41, 40, 39, 40, 41, 47, 48, 49]) {
      for (const row of rows) cells.set(row.id, []);
      table.setColumns(taskColumnLayout(width).columns);
      const lines = table.render(width);
      const measurement = table.measure(width);
      assert.equal(measurement.height, lines.length);
      for (const row of rows) {
        const segments = cells.get(row.id);
        const primaryWidth = visibleWidth(segments[0]) - 2; // Cell padding, not gutter.
        assert.ok(primaryWidth >= (width >= 48 ? 29 : 27), `readable at ${width}`);
        assert.equal(
          segments.map(segment => segment.trim()).join(" "),
          row.name.replace(/\s+/g, " "),
          "wrapping retains full primary values for comparison",
        );
      }
      assert.equal(
        lines.some(line => line.startsWith("→ ")),
        gutter,
      );
    }
  }
});

test("task view caps reading width without capping the underlying Table", () => {
  const table = createTaskTable();
  const view = taskTableView(table);
  const capped = view.render(100);
  assert.deepEqual(view.render(200), capped);
  assert.ok(capped.every(line => visibleWidth(line) <= 100));
  assert.match(capped.join("\n"), /Build\s+Running\s+0s/);
  assert.ok(
    table.render(200).some(line => visibleWidth(line) === 200),
    "core expand remains consumer-controlled",
  );
  checkResponsive(view, /Build/);
});

test("responsive view preserves multiline names, compact ellipsis and render caching", () => {
  let headers = 0;
  const table = createTaskTable({
    header: value => {
      headers++;
      return value;
    },
  });
  const view = taskTableView(table);
  table.setRows([
    {
      id: "build",
      name: "Build the terminal table with readable wrapped task information\n第二行",
      status: "Running late",
      seconds: 123456,
    },
  ]);
  const wide = view.render(80).map(stripTerminalSequences).join("\n");
  assert.match(wide, /Runn\.\.\./);
  assert.match(wide, /1\.\.\./);
  assert.match(wide, /第二行/);
  const count = headers;
  view.render(80);
  assert.equal(headers, count, "same-width rendering does not reinstall columns");
  const narrow = view.render(40);
  assert.ok(narrow.length > view.render(80).length, "primary names wrap at narrow widths");
  assert.match(narrow.map(stripTerminalSequences).join("\n"), /第二行/);
  assert.ok(narrow.every(line => visibleWidth(line) <= 40));
  assert.equal(stripTerminalSequences(view.render(9)[0]), "Needs ...");
  assert.equal(view.render(80).map(stripTerminalSequences).join("\n"), wide);
  table.setRows([{ id: "new", name: "New task", status: "Done", seconds: 4 }]);
  assert.match(view.render(40).map(stripTerminalSequences).join("\n"), /New task\s+Done/);
});

function registration(extension) {
  const commands = new Map();
  const events = new Map();
  extension({
    registerCommand: (name, command) => commands.set(name, command.handler),
    on: (name, handler) => {
      events.set(name, handler);
      return () => events.delete(name);
    },
  });
  return { commands, events };
}

for (const [extension, command] of [
  [widgetExample, "table-demo"],
  [screenExample, "table-screen"],
]) {
  test(`${command} warns outside the terminal UI when UI is available`, async () => {
    const { commands } = registration(extension);
    const notifications = [];
    await commands.get(command)("", {
      mode: "rpc",
      hasUI: true,
      ui: { notify: (...args) => notifications.push(args) },
    });
    assert.deepEqual(notifications, [[`/${command} needs the terminal UI`, "warning"]]);
  });

  test(`${command} safely returns outside the terminal UI without UI`, async () => {
    const { commands } = registration(extension);
    for (const mode of ["rpc", "json", "print"]) {
      await commands.get(command)("", {
        mode,
        hasUI: false,
        get ui() {
          return assert.fail("must not access UI when unavailable");
        },
      });
    }
  });
}

test("live row-value styling emphasizes only statuses and isolates multiline segments", () => {
  const calls = [];
  const makeTheme = offset => ({
    fg: (role, value) => {
      calls.push([role, value, false]);
      return `\x1b[${{ muted: 31, accent: 32, success: 33 }[role] + offset}m${value}\x1b[39m`;
    },
    style: (value, { fg, bold }) => {
      calls.push([fg, value, bold]);
      return fg === undefined
        ? `\x1b[1m${value}\x1b[22m`
        : `\x1b[${{ muted: 31, accent: 32, success: 33 }[fg] + offset};1m${value}\x1b[39;22m`;
    },
  });
  let active = makeTheme(0);
  const table = new Table({
    columns: [
      { id: "name", header: "", width: 4, value: r => r.name },
      { id: "status", header: "", width: 8, value: r => r.status },
      { id: "time", header: "", width: 3, value: r => `${r.seconds}s` },
    ],
    rows: [
      { id: "xy", name: "x\ny", status: "Queued", seconds: 0 },
      { id: "z", name: "z", status: "Running", seconds: 1 },
      { id: "w", name: "w", status: "Done", seconds: 4 },
    ],
    theme: taskTheme(() => active),
    showHeader: false,
    padding: 0,
  });
  const first = table.render(15);
  assert.deepEqual(first.map(stripTerminalSequences), [
    "x   Queued  0s ",
    "y              ",
    "z   Running 1s ",
    "w   Done    4s ",
  ]);
  assert.deepEqual(calls, [
    ["muted", "Queued  ", false],
    ["muted", "        ", false],
    [undefined, "Running ", true],
    ["success", "Done    ", false],
  ]);
  // Interpret the self-closing test styles at each visible character.
  const states = line => {
    let fg = null,
      bold = false;
    const result = [];
    for (const token of (line + "!").match(/\x1b\[[\d;]*m|[^\x1b]/gu)) {
      if (token.startsWith("\x1b")) {
        for (const code of token.slice(2, -1).split(";").map(Number)) {
          if (code === 0) {
            fg = null;
            bold = false;
          } else if (code === 1) bold = true;
          else if (code === 22) bold = false;
          else if (code === 39) fg = null;
          else if (code >= 30 && code <= 37) fg = code;
        }
      } else result.push({ fg, bold });
    }
    return result;
  };
  for (const [index, line] of first.entries()) {
    const cells = states(line);
    assert.ok(
      cells
        .slice(0, 4)
        .concat(cells.slice(12))
        .every(c => c.fg === null && !c.bold),
    );
    assert.ok(
      cells.slice(4, 12).every(c => c.fg === [31, 31, null, 33][index] && c.bold === (index === 2)),
    );
  }
  active = makeTheme(3);
  table.invalidate(); // No callback replacement: the same accessor sees the new theme.
  const next = table.render(15);
  assert.deepEqual(next.map(stripTerminalSequences), first.map(stripTerminalSequences));
  assert.ok(
    states(next[0])
      .slice(4, 12)
      .every(c => c.fg === 34 && !c.bold),
  );
  assert.ok(
    states(next[2])
      .slice(4, 12)
      .every(c => c.fg === null && c.bold),
  );
  assert.ok(
    states(next[3])
      .slice(4, 12)
      .every(c => c.fg === 36 && !c.bold),
  );
});

test("live widget batches redraws and stops on replacement, clear, disposal and shutdown", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { commands, events } = registration(widgetExample);
  let component;
  let renders = 0;
  const ui = {
    theme: plainTheme,
    setWidget: (_key, factory) => {
      component?.dispose();
      component = factory?.({ requestRender: () => renders++ }, ui.theme);
    },
  };
  const ctx = { mode: "tui", ui };
  const show = commands.get("table-demo");
  await show("", ctx);
  assert.match(text(component), /Running\s+0s/);
  t.mock.timers.tick(1000);
  assert.match(text(component), /Running\s+1s/);
  assert.equal(renders, 1);
  await show("", ctx);
  t.mock.timers.tick(1000);
  assert.equal(renders, 2, "replacement leaves only one timer");
  assert.match(text(component), /Running\s+1s/);
  // Theme invalidation must reach the cached table through the wrapper.
  ui.theme = { style: value => `\x1b[31m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(component.render(80).some(line => line.includes("\x1b[31m")));
  checkResponsive(component, /Build/);
  component.render(40);
  ui.theme = { style: value => `\x1b[34m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(component.render(40).some(line => line.includes("\x1b[34m")));
  assert.ok(component.render(80).some(line => line.includes("\x1b[34m")));
  await show("clear", ctx);
  t.mock.timers.tick(1000);
  assert.equal(renders, 2);
  assert.equal(component, undefined);
  await show("", ctx);
  component.dispose();
  component.dispose();
  t.mock.timers.tick(1000);
  assert.equal(renders, 2);
  await show("", ctx);
  events.get("session_shutdown")();
  events.get("session_shutdown")();
  t.mock.timers.tick(1000);
  assert.equal(renders, 2);
  await show("", ctx);
  events.get("session_start")();
  t.mock.timers.tick(1000);
  assert.equal(renders, 2);
  await show("", { mode: "rpc", ui });
  t.mock.timers.tick(1000);
  assert.equal(renders, 2);
});

test("packed widget uses replaced Pi host themes on invalidation and row updates without remounting", async () => {
  const show = registration(packedExample).commands.get("packed-table");
  const makeTheme = (accent, muted) => ({
    fg: (role, value) => `\x1b[${{ accent, muted }[role]}m${value}\x1b[39m`,
  });
  let component;
  let mounts = 0;
  let redraws = 0;
  const tui = { requestRender: () => redraws++ };
  const ui = {
    theme: makeTheme(31, 33),
    setWidget: (_key, factory) => {
      mounts++;
      component = factory(tui, ui.theme);
    },
  };
  const ctx = { mode: "tui", ui };
  const assertStyles = (accent, muted, step) => {
    const rendered = component.render(80).join("\n");
    assert.match(rendered, new RegExp(`\\x1b\\[${accent}m[^\\x1b]*Step`));
    assert.match(rendered, new RegExp(`\\x1b\\[${muted}m╭`));
    assert.match(stripTerminalSequences(rendered), new RegExp(`${step}\\s+│\\s+Updated`));
  };
  await show("", ctx);
  const mounted = component;
  assertStyles(31, 33, 1);

  ui.theme = makeTheme(32, 34); // Replace the object, not its methods.
  component.invalidate();
  tui.requestRender(); // Theme redraws belong to the Pi host.
  assertStyles(32, 34, 1);
  assert.equal(redraws, 1);

  ui.theme = makeTheme(35, 36);
  await show("", ctx); // setRows invalidates and the command requests a redraw.
  assertStyles(35, 36, 2);
  assert.equal(component, mounted);
  assert.equal(mounts, 1);
  assert.equal(redraws, 2);
});

test("height paging fits complete multiline rows and table overhead, isolating oversized rows", () => {
  const rows = ["a\nb", "c", "too\ntall\nfor\nthis\npage", "d"];
  const table = new Table({
    columns: [{ id: "name", header: "H\nH", width: 4, value: row => row }],
    rows,
    border: "rounded",
    showRowSeparators: true,
    padding: 0,
  });
  const pages = fitTablePages(table, rows, 6, 9);
  assert.deepEqual(pages, [
    { start: 0, end: 2, fits: true },
    { start: 2, end: 3, fits: false },
    { start: 3, end: 4, fits: true },
  ]);
  for (const page of pages.filter(page => page.fits)) {
    table.setRows(rows.slice(page.start, page.end));
    assert.ok(table.render(6).length <= 9);
  }
});

test("picker fits complete responsive pages without transient display rows or selection", t => {
  initTheme("dark", false);
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS);
  let rows = Array.from("ABCDEFGH", letter => ({
    id: letter,
    name: letter.repeat(30),
    status: "ok",
    seconds: 1,
  }));
  const table = createTaskTable(() => plainTheme);
  const results = [];
  const picker = createTaskPicker(
    { terminal: { columns: 84, rows: 14 }, requestRender() {} },
    () => plainTheme,
    bindings,
    row => results.push(row),
    rows,
    () => true,
    table,
  );
  let allowedRows,
    installedRows = rows.slice(0, 7);
  const setRows = table.setRows.bind(table),
    setSelection = table.setSelection.bind(table);
  // Observe every display write, including temporary writes restored before rendering.
  // Repeated presentation writes are fine; candidate slices and cleared selection are not.
  t.mock.method(table, "setRows", next => {
    assert.ok(
      allowedRows.some(
        slice => slice.length === next.length && slice.every((row, index) => row === next[index]),
      ),
      "only a presented page may reach the display",
    );
    installedRows = next;
    setRows(next);
  });
  t.mock.method(table, "setSelection", next => {
    assert.equal(installedRows[next?.rowIndex]?.id, "A", "fitting preserves the selected identity");
    assert.equal(next.focused, true);
    setSelection(next);
  });
  const assertPage = (width, pageRows, page, total, selected = pageRows[0]) => {
    const lines = picker.render(width);
    assert.ok(lines.length <= 12, "picker fits Pi host height including screen overhead");
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    const noticeLines = taskColumnLayout(width).hiddenLabels.length ? 1 : 0;
    const body = lines
      .slice(2, -2 - noticeLines)
      .map(stripTerminalSequences)
      .join("\n");
    for (const row of rows) {
      assert.equal(
        body.split(row.id).length - 1,
        pageRows.includes(row) ? 30 : 0,
        `all or none of row ${row.id} at width ${width}`,
      );
    }
    assert.match(body, new RegExp(`→.*${selected.id}`));
    if (width >= 39)
      assert.match(
        lines.map(stripTerminalSequences).join("\n"),
        new RegExp(`page ${page}/${total}\\b`),
      );
  };
  // Eight body lines at full width; the hidden-column notice reserves one at reduced column layouts.
  // At 49/48 all fields leave 30/29 terminal cells for names, so these rows switch height.
  // At 40 status leaves 27 terminal cells; at 39 name-only leaves 35 (16 at 20).
  // Expected boundaries are independent of fitTablePages.
  for (const [width, count] of [
    [80, 7],
    [49, 7],
    [48, 3],
    [47, 6],
    [41, 3],
    [40, 3],
    [39, 6],
    [20, 3],
    [39, 6],
    [40, 3],
    [41, 3],
    [47, 6],
    [48, 3],
    [49, 7],
    [80, 7],
  ]) {
    const first = rows.slice(0, count);
    allowedRows = [installedRows, first];
    picker.prepareViewport(width + 4, 14);
    assertPage(width, first, 1, Math.ceil(rows.length / count));
  }
  rows = rows.map(row => ({ ...row, seconds: 2 }));
  allowedRows = [installedRows, rows.slice(0, 7)];
  picker.updateRows(rows);
  assertPage(80, rows.slice(0, 7), 1, 2);
  picker.handleInput("s"); // Ascending sort keeps A selected while fitting again.
  assertPage(80, rows.slice(0, 7), 1, 2);
  // Navigation changes the target deliberately, unlike fitting.
  t.mock.restoreAll();
  picker.handleInput("\x1b[6~");
  assertPage(80, rows.slice(7), 2, 2);
  picker.prepareViewport(44, 14);
  assertPage(40, rows.slice(6), 3, 3, rows[7]);
  picker.prepareViewport(84, 14);
  assertPage(80, rows.slice(7), 2, 2);
  picker.handleInput("\r");
  assert.deepEqual(results, [rows[7]], "resize preserves the chosen row object");
});

test("picker changes display columns only when its inset-adjusted column layout changes", t => {
  initTheme("dark", false);
  const table = createTaskTable();
  const installed = [];
  const setColumns = table.setColumns.bind(table);
  t.mock.method(table, "setColumns", columns => {
    installed.push(columns);
    setColumns(columns);
  });
  const picker = createTaskPicker(
    { terminal: { columns: 84, rows: 14 }, requestRender() {} },
    () => plainTheme,
    new KeybindingsManager(TUI_KEYBINDINGS),
    undefined,
    screenTasks(),
    () => true,
    table,
  );
  assert.deepEqual(installed, [taskColumnLayout(80).columns]);
  picker.prepareViewport(104, 16);
  picker.updateRows(screenTasks());
  assert.equal(installed.length, 1, "same-layout refits do not reinstall columns");
  let previous = taskColumnLayout(80);
  for (const width of [49, 48, 47, 41, 40, 39, 40, 41, 47, 48, 49]) {
    const before = installed.length;
    picker.prepareViewport(width + 4, 14);
    const layout = taskColumnLayout(width);
    assert.equal(installed.at(-1), layout.columns);
    assert.equal(installed.length, before + (layout === previous ? 0 : 1));
    previous = layout;
    const output = picker.render().map(stripTerminalSequences).join("\n");
    const header = picker.render().map(stripTerminalSequences)[2];
    assert.equal(/\bStatus\b/.test(header), !layout.hiddenLabels.includes("Status"));
    assert.equal(/\bTime\b/.test(header), !layout.hiddenLabels.includes("Time"));
    assert.equal(output.includes("Hidden:"), layout.hiddenLabels.length > 0);
    if (layout.hiddenLabels.length)
      assert.match(
        output,
        new RegExp(`Hidden: ${layout.hiddenLabels.join(" · ")} · widen to show`),
      );
  }
});

test("picker preserves identity across pages, sort, resize and completes once", () => {
  initTheme("dark", false);
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.up": "ctrl+u",
    "tui.select.down": "s",
    "tui.select.confirm": "ctrl+y",
    "tui.select.cancel": "ctrl+x",
    "tui.select.pageDown": "ctrl+d",
    "tui.select.pageUp": "ctrl+b",
  });
  const rows = screenTasks();
  const results = [];
  const picker = createTaskPicker(
    { terminal: { columns: 80, rows: 14 }, requestRender() {} },
    () => plainTheme,
    bindings,
    row => results.push(row),
    rows,
  );
  const plain = () => picker.render(76).map(stripTerminalSequences).join("\n");
  assert.match(plain(), /→.*Task 01/);
  picker.handleInput("s"); // Configured navigation outranks local sort.
  assert.match(plain(), /task order/);
  assert.match(plain(), /→.*Task 02/);
  picker.handleInput("\x04");
  assert.match(plain(), /→.*Task 07/);
  picker.handleInput("\x15"); // Cross back by one logical row.
  assert.match(plain(), /→.*Task 06/);
  assert.equal(results.length, 0);
  for (const [w, h] of [
    [200, 30],
    [80, 14],
    [60, 12],
    [20, 8],
    [9, 8],
    [80, 2],
  ]) {
    picker.prepareViewport(w, h);
    assert.ok(
      picker.render(w).every(line => visibleWidth(line) <= Math.min(100, Math.max(1, w - 4))),
    );
    assert.ok(picker.render(w).length <= Math.max(1, h - 2));
  }
  picker.handleInput("\x19");
  assert.equal(results.length, 0, "hidden target cannot activate");
  picker.prepareViewport(80, 14);
  picker.focused = false;
  assert.match(plain(), /•.*Task 06/);
  picker.handleInput("\x19");
  assert.equal(results.length, 0);
  picker.focused = true;
  picker.handleInput("\x19");
  picker.handleInput("\x19");
  picker.handleInput("\x18");
  assert.deepEqual(results, [rows[5]]);
  const final = picker.render(76);
  picker.dispose();
  picker.prepareViewport(20, 2);
  picker.invalidate();
  picker.updateRows([]);
  assert.deepEqual(picker.render(76), final);
});

test("picker reconciles refresh/removal, sorts full definitions and navigation does not refit", () => {
  initTheme("dark", false);
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS);
  let readableRows;
  const rows = screenTasks().map(row => ({
    ...row,
    get name() {
      if (readableRows)
        assert.ok(
          readableRows.has(row.id),
          "navigation must not evaluate off-page fitting candidates",
        );
      return row.name;
    },
  }));
  const table = createTaskTable();
  const results = [];
  const picker = createTaskPicker(
    { terminal: { columns: 80, rows: 14 }, requestRender() {} },
    () => plainTheme,
    bindings,
    row => results.push(row),
    rows,
    () => true,
    table,
  );
  const plain = () => picker.render(76).map(stripTerminalSequences).join("\n");
  // Allow zero, one or many evaluations of the presented page, on any table.
  // Refitting candidate pages would read rows outside that page.
  readableRows = new Set(rows.slice(0, 6).map(row => row.id));
  picker.handleInput("\x1b[B");
  assert.match(plain(), /→.*Task 02/);
  readableRows = new Set(rows.slice(6, 12).map(row => row.id));
  picker.handleInput("\x1b[6~");
  assert.match(plain(), /→.*Task 07/);
  assert.match(plain(), /Multiline task detail/);
  readableRows = new Set(rows.slice(0, 6).map(row => row.id));
  picker.handleInput("\x1b[5~");
  picker.handleInput("\x1b[B");
  assert.match(plain(), /→.*Task 02/);
  readableRows = undefined;
  picker.handleInput("s");
  picker.handleInput("s");
  assert.match(plain(), /task descending/);
  assert.match(plain(), /→.*Task 02/);
  picker.prepareViewport(40, 14);
  picker.handleInput("s");
  picker.handleInput("s");
  assert.match(plain(), /time descending/);
  assert.doesNotMatch(picker.render().map(stripTerminalSequences)[2], /\bTime\b/);
  assert.match(plain(), /→.*Task 02/);
  const replacement = rows.map(row => ({ ...row, name: row.name + " refreshed" }));
  picker.updateRows(replacement);
  assert.match(plain(), /→.*Task 02 refreshed/);
  picker.updateRows(replacement.filter(row => row.id !== rows[1].id));
  assert.doesNotMatch(plain(), /→/);
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  picker.updateRows([]);
  assert.match(plain(), /No tasks/);
  assert.doesNotMatch(plain(), /page 1\/0|choose|previous page|next page/);
  picker.updateRows(rows);
  assert.doesNotMatch(plain(), /→/);
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  picker.handleInput("\x1b[B");
  assert.match(plain(), /→/);
  picker.handleInput("\x1b");
  picker.handleInput("\r");
  assert.deepEqual(results, [undefined]);
});

test("picker blocks unavailable, missing-action and oversized targets, then recovers", () => {
  initTheme("dark", false);
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS);
  const rows = [{ id: "tall", name: "line\n".repeat(20), status: "Running", seconds: 0 }];
  const results = [];
  let available = false;
  const picker = createTaskPicker(
    { terminal: { columns: 80, rows: 14 }, requestRender() {} },
    () => plainTheme,
    bindings,
    row => results.push(row),
    rows,
    () => available,
  );
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  picker.prepareViewport(80, 60);
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  available = true;
  picker.invalidate();
  picker.handleInput("\r");
  assert.deepEqual(results, [rows[0]]);
  const passive = createTaskPicker(
    { terminal: { columns: 80, rows: 60 }, requestRender() {} },
    () => plainTheme,
    bindings,
    undefined,
    rows,
  );
  assert.doesNotMatch(passive.render(76).join("\n"), /choose/);
  passive.handleInput("\r");
});

test("inspection reserves full default and multiple cancel hints before secondary actions", async () => {
  initTheme("dark", false);
  for (const keys of [undefined, ["escape", "ctrl+x", "ctrl+c"]]) {
    const bindings = new KeybindingsManager(
      TUI_KEYBINDINGS,
      keys ? { "tui.select.cancel": keys } : {},
    );
    const close = `${bindings.getKeys("tui.select.cancel").join("/")} close`;
    let component;
    let viewport;
    const pending = registration(screenExample).commands.get("table-screen")("", {
      mode: "tui",
      ui: {
        theme: plainTheme,
        notify: () => {},
        custom: (factory, options) =>
          new Promise(resolve => {
            viewport = options.overlayOptions.visible;
            component = factory(
              { terminal: { columns: 80, rows: 14 }, requestRender: () => {} },
              plainTheme,
              bindings,
              resolve,
            );
          }),
      },
    });
    for (const width of [visibleWidth(close), visibleWidth(close) + 2, 60, 80, 120]) {
      viewport(width + 4, 14);
      const lines = component.render(width).map(stripTerminalSequences);
      assert.ok(lines.at(-2).startsWith(close), `full close instruction at ${width}`);
      assert.ok(lines.every(line => visibleWidth(line) <= width));
      if (width <= visibleWidth(close) + 2) assert.equal(lines.at(-2), close);
    }
    component.handleInput("\x1b");
    await pending;
  }
});

test("picker refreshes unselected rows and recovers from narrow or unknown geometry", () => {
  initTheme("dark", false);
  const rows = screenTasks();
  const results = [];
  let redraws = 0;
  let theme = plainTheme;
  const picker = createTaskPicker(
    {
      terminal: { columns: 80, rows: 14 },
      requestRender() {
        redraws++;
      },
    },
    () => theme,
    new KeybindingsManager(TUI_KEYBINDINGS),
    row => results.push(row),
    rows,
  );
  const plain = () => picker.render(76).map(stripTerminalSequences).join("\n");
  const updated = rows.map((row, index) =>
    index === 1 ? { ...row, name: "Updated second task" } : row,
  );
  picker.updateRows(updated); // Selected ID, object and index are unchanged.
  assert.equal(redraws, 1);
  assert.match(plain(), /Updated second task/);
  assert.match(plain(), /→.*Task 01/);
  picker.handleInput("\x1b[5~"); // Previous page clamps without changing the target.
  assert.match(plain(), /→.*Task 01/);
  picker.prepareViewport(9, 14);
  picker.handleInput("\r");
  assert.equal(results.length, 0, "too-narrow target cannot activate even with enough height");
  picker.prepareViewport(80, undefined);
  assert.match(plain(), /host height unavailable/);
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  picker.prepareViewport(80, 14);
  theme = {
    style: value => `\x1b[32m${value}\x1b[39m`,
    fg: (_role, value) => `\x1b[32m${value}\x1b[39m`,
  };
  picker.invalidate();
  assert.ok(picker.render(76).some(line => line.includes("\x1b[32m")));
  picker.focused = false;
  assert.match(plain(), /•.*Task 01/);
  theme = plainTheme;
  picker.invalidate();
  assert.ok(picker.render(76).every(line => !line.includes("\x1b[32m")));
  picker.focused = true;
  picker.handleInput("\r");
  assert.deepEqual(results, [rows[0]], "recovery preserves the original target");
});

test("picker budgets the hidden-column notice and prioritizes configured close controls at small heights", () => {
  initTheme("dark", false);
  const rows = screenTasks().slice(0, 4);
  const results = [];
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.cancel": ["ctrl+x", "ctrl+c"],
  });
  const picker = createTaskPicker(
    { terminal: { columns: 84, rows: 10 }, requestRender() {} },
    () => plainTheme,
    bindings,
    row => results.push(row),
    rows,
  );
  const lines = () => picker.render().map(stripTerminalSequences);
  assert.doesNotMatch(lines().join("\n"), /Hidden:/);
  assert.match(lines().join("\n"), /Task 03/);
  picker.handleInput("\x1b[B"); // Task 02 remains selected through all geometry changes.
  picker.prepareViewport(44, 10);
  assert.match(lines().join("\n"), /Hidden: Time · widen to show/);
  assert.match(lines().join("\n"), /→.*Task 02/);
  assert.doesNotMatch(
    lines().join("\n"),
    /Task 03/,
    "the hidden-column notice costs a real row-budget line",
  );
  assert.equal(lines().length, 8);
  for (const height of [8, 7, 6, 4]) {
    picker.prepareViewport(44, height);
    assert.ok(lines().length <= height - 2);
    assert.ok(lines().every(line => visibleWidth(line) <= 40));
    assert.ok(lines().some(line => line.startsWith("ctrl+x/ctrl+c close")));
    if (height < 8) assert.doesNotMatch(lines().join("\n"), /Hidden:/);
    picker.handleInput("\r");
    assert.equal(results.length, 0, "non-fitting target cannot be confirmed");
  }
  picker.prepareViewport(13, 10);
  assert.ok(lines().every(line => visibleWidth(line) <= 9));
  picker.handleInput("\r");
  assert.equal(results.length, 0);
  picker.prepareViewport(43, 10);
  assert.match(lines().join("\n"), /Hidden: Status · Time · widen to show/);
  assert.match(lines().join("\n"), /→.*Task 02/);
  picker.prepareViewport(84, 10);
  assert.doesNotMatch(lines().join("\n"), /Hidden:/);
  assert.match(lines().join("\n"), /→.*Task 02/);
  assert.match(lines().join("\n"), /Task 03/);
  picker.handleInput("\x18");
  assert.deepEqual(results, [undefined], "configured cancellation still closes");
});

test("picker command distinguishes chosen task from cancellation and reopens fresh", async () => {
  initTheme("dark", false);
  const open = registration(screenExample).commands.get("table-screen");
  let component;
  let completions = 0;
  const notifications = [];
  const ctx = {
    mode: "tui",
    ui: {
      theme: plainTheme,
      notify: message => notifications.push(message),
      custom: factory =>
        new Promise(resolve => {
          component = factory(
            { terminal: { columns: 80, rows: 14 }, requestRender() {} },
            plainTheme,
            new KeybindingsManager(TUI_KEYBINDINGS),
            result => {
              completions++;
              component.dispose();
              resolve(result);
            },
          );
        }),
    },
  };
  const first = open("", ctx);
  component.handleInput("\x1b[B");
  component.handleInput("\r");
  component.handleInput("\r");
  await first;
  assert.deepEqual(notifications, ["Chose Task 02"]);
  const second = open("", ctx);
  assert.match(component.render(76).map(stripTerminalSequences).join("\n"), /→.*Task 01/);
  component.handleInput("\x1b");
  component.handleInput("\r");
  await second;
  assert.equal(completions, 2);
  assert.deepEqual(notifications, ["Chose Task 02"]);
});
