import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import {
  KeybindingsManager,
  TUI_KEYBINDINGS,
  getKeybindings,
  setKeybindings,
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
const plainTheme = { style: text => text, fg: (_color, text) => text };
const text = component => component.render(80).map(stripTerminalSequences).join("\n");

function checkResponsive(component, primary) {
  // Cross both boundaries down and back; headers must recover with the rows.
  for (const width of [
    200, 80, 60, 49, 48, 47, 41, 40, 39, 20, 9, 7, 0, 39, 40, 41, 47, 48, 49, 200,
  ]) {
    const lines = component.render(width);
    assert.ok(
      lines.every(line => visibleWidth(line) <= width),
      `bounded at ${width}`,
    );
    const plain = lines.map(stripTerminalSequences).join("\n");
    if (width >= 8) {
      assert.match(plain, primary);
      assert.doesNotMatch(plain, /Needs width \d+/);
      const header = lines
        .map(stripTerminalSequences)
        .find(line => /\bTask\b/.test(line) && !/inspection/.test(line));
      assert.ok(header);
      assert.equal(/\bStatus\b/.test(header), width >= 40);
      assert.equal(/\bTime\b/.test(header), width >= 48);
    } else if (width === 0) assert.deepEqual(lines, []);
    else assert.match(plain, /^Need\.\.\./m);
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

test("task boundary layouts retain readable ordinary and multiline names", () => {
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
  const cells = new Map();
  const table = createTaskTable({
    cell: (value, { row, columnId }) => {
      if (columnId === "name") cells.get(row.id).push(value);
      return value;
    },
  });
  table.setRows(rows);

  for (const width of [49, 48, 47, 41, 40, 39, 40, 41, 47, 48, 49]) {
    for (const row of rows) cells.set(row.id, []);
    table.setColumns(taskColumnLayout(width).columns);
    table.render(width);
    for (const row of rows) {
      const segments = cells.get(row.id);
      const primaryWidth = visibleWidth(segments[0]); // Unbordered cells have no edge padding.
      assert.ok(primaryWidth >= (width >= 48 ? 29 : 27), `readable at ${width}`);
      assert.equal(
        segments.map(segment => segment.trim()).join(" "),
        row.name.replace(/\s+/g, " "),
        "wrapping retains full primary values for comparison",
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
  assert.equal(stripTerminalSequences(view.render(7)[0]), "Need...");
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

function pickerFixture(t, overrides = {}, rows = screenTasks()) {
  initTheme("dark", false);
  const previous = getKeybindings();
  setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, overrides));
  t.after(() => setKeybindings(previous));
  const results = [];
  let redraws = 0;
  const picker = createTaskPicker(
    { requestRender: () => redraws++ },
    () => plainTheme,
    row => results.push(row),
    rows,
  );
  const output = (width = 80) => picker.render(width).map(stripTerminalSequences).join("\n");
  return { picker, results, output, redraws: () => redraws };
}

test("picker uses globally configured keys and matching hints without stealing sorting conflicts", t => {
  const { picker, output, results } = pickerFixture(t, {
    "tui.select.down": "s",
    "tui.select.confirm": "ctrl+y",
    "tui.select.cancel": ["ctrl+x", "ctrl+c"],
  });
  assert.match(output(), /ctrl\+x\/ctrl\+c close/);
  assert.match(output(), /ctrl\+y choose/);
  assert.match(output(), /s next/);
  assert.doesNotMatch(output(), /sort descending/);
  picker.handleInput("s");
  assert.match(output(), /task order/);
  picker.handleInput("\x19");
  picker.handleInput("\x18");
  picker.handleInput("\x19");
  assert.deepEqual(results, [screenTasks()[1]]);
});

test("picker omits hints for unbound actions and singleton navigation", t => {
  const { output } = pickerFixture(
    t,
    { "tui.select.confirm": [], "tui.select.cancel": [] },
    screenTasks().slice(0, 1),
  );
  assert.equal(output().split("\n").at(-2), "");
});

test("picker preserves task identity through sorting, refresh and width-only resizing", t => {
  const rows = screenTasks();
  const { picker, results, output, redraws } = pickerFixture(t, {}, rows);
  picker.handleInput("\x1b[B");
  picker.handleInput("s");
  assert.match(output(), /task descending/);
  const refreshed = rows.map(row => ({ ...row, name: row.name + " refreshed" }));
  picker.updateRows(refreshed);
  for (const width of [80, 60, 80]) {
    const lines = picker.render(width);
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    assert.match(lines.map(stripTerminalSequences).join("\n"), /Task 02 refreshed/);
    assert.ok(lines.length < 15, "fixed five-row picker stays compact");
  }
  picker.handleInput("\r");
  assert.deepEqual(results, [refreshed[1]]);
  assert.ok(redraws() >= 3);
});

test("picker delegates focus and navigation and closes only once on cancellation or disposal", t => {
  const { picker, results, output } = pickerFixture(t);
  picker.focused = false;
  assert.equal(output().split("\n").at(-2), "", "unfocused input has no actionable hints");
  picker.handleInput("\x1b[B");
  picker.handleInput("\r");
  assert.deepEqual(results, []);
  picker.focused = true;
  picker.handleInput("\r");
  picker.handleInput("\x1b");
  assert.deepEqual(results, [screenTasks()[0]]);

  const canceled = pickerFixture(t);
  canceled.picker.handleInput("\x1b");
  canceled.picker.handleInput("\r");
  assert.deepEqual(canceled.results, [undefined]);
  const disposed = pickerFixture(t);
  disposed.picker.dispose();
  disposed.picker.handleInput("\r");
  disposed.picker.updateRows([]);
  assert.deepEqual(disposed.results, []);
});

test("picker renders single-line tasks, statuses, and empty state with usable cancellation", t => {
  const { picker, output, results } = pickerFixture(t);
  assert.ok(screenTasks().every(row => !row.name.includes("\n")));
  assert.match(output(), /Running/);
  assert.match(output(), /Queued/);
  assert.match(output(), /Done/);
  picker.updateRows([]);
  const empty = output();
  assert.doesNotMatch(empty, /choose|previous|next|page up|page down|sort descending/);
  assert.match(empty, /close/);
  picker.handleInput("\r");
  assert.deepEqual(results, []);
  picker.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("picker command distinguishes chosen task from cancellation and reopens fresh", async t => {
  pickerFixture(t);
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
          component = factory({ requestRender() {} }, plainTheme, getKeybindings(), result => {
            completions++;
            component.dispose();
            resolve(result);
          });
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
  component.handleInput("\x1b");
  component.handleInput("\r");
  await second;
  assert.equal(completions, 2);
  assert.deepEqual(notifications, ["Chose Task 02"]);
});
