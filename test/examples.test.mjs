import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import {
  CURSOR_MARKER,
  KeybindingsManager,
  TUI_KEYBINDINGS,
  TuiAltScreen,
  stripTerminalSequences,
} from "@earendil-works/pi-tui";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { Table } from "../dist/index.js";
import { assertHiddenNotice, assertLinesWithinWidth } from "./helpers/render-assertions.mjs";
import { decodeSgr } from "./helpers/sgr.mjs";

const jiti = createJiti(import.meta.url, {
  alias: { "@pmbaumgartner/pi-table": new URL("../dist/index.js", import.meta.url).pathname },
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
const { taskTheme, createTaskTable, taskTableView } = await jiti.import(
  "../examples/task-table.ts",
);
const plainTheme = { style: text => text, fg: (_color, text) => text };

test("semantic-span example recomputes source matches and resolves replaced live themes", async () => {
  initTheme("dark", false);
  const { default: spansExample } = await jiti.import("../examples/styled-spans.ts");
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, { "tui.select.cancel": "ctrl+x" });
  let command;
  let component;
  let redraws = 0;
  let closed = false;
  let color = 31;
  const ui = {
    get theme() {
      return { style: text => text, fg: (_token, text) => `\x1b[${color}m${text}\x1b[39m` };
    },
    custom: (factory, options) => {
      assert.deepEqual(options.blocked, { kind: "question", message: "Highlight issue titles" });
      component = factory({ requestRender: () => redraws++ }, plainTheme, keys, () => {
        closed = true;
      });
    },
  };
  spansExample({
    registerCommand: (_name, definition) => {
      command = definition;
    },
  });
  await command.handler("", { mode: "tui", ui });
  component.focused = true; // As Pi does on mount; the Input then marks the IME cursor.
  assert.ok(component.render(80)[0].includes(CURSOR_MARKER));
  assert.match(stripTerminalSequences(component.render(80).at(-1)), /^ctrl\+x close · /);
  component.handleInput("semantic");
  let lines = component.render(80);
  assert.ok(lines.some(line => line.includes("\x1b[31msemantic\x1b[39m")));
  assert.ok(
    lines.some(line => stripTerminalSequences(line).includes("working · Build semantic spans")),
  );
  assert.equal(redraws, 1);
  color = 32;
  component.invalidate();
  lines = component.render(80);
  assert.ok(lines.some(line => line.includes("\x1b[32msemantic\x1b[39m")));
  component.handleInput("\x1b");
  assert.equal(closed, false, "the rebound default cancel key does not close");
  component.handleInput("\x18");
  assert.equal(closed, true);
});
const text = component => component.render(80).map(stripTerminalSequences).join("\n");

function checkResponsive(component, primary) {
  // Cross both boundaries down and back; headers must recover with the rows.
  for (const width of [
    200, 80, 60, 23, 22, 21, 20, 19, 18, 17, 16, 15, 9, 7, 0, 15, 16, 17, 20, 21, 22, 200,
  ]) {
    const lines = component.render(width);
    assertLinesWithinWidth(lines, width);
    const plain = lines.map(stripTerminalSequences).join("\n");
    if (width >= 8) {
      assert.match(plain, primary);
      assert.doesNotMatch(plain, /Needs width \d+/);
      const header = lines
        .map(stripTerminalSequences)
        .find(line => /\bTask\b/.test(line) && !/inspection/.test(line));
      assert.ok(header);
      assert.equal(/\bStatus\b/.test(header), width >= 16);
      assert.equal(/\bTime\b/.test(header), width >= 21);
    } else if (width === 0) assert.deepEqual(lines, []);
    else assert.match(plain, /^Need\.\.\./m);
  }
}

test("task priorities disclose omitted fields and restore on growth", () => {
  const view = taskTableView(createTaskTable());
  for (const [width, hidden] of [
    [22, []],
    [21, []],
    [20, ["Time"]],
    [16, ["Time"]],
    [15, ["Status", "Time"]],
    [16, ["Time"]],
    [21, []],
  ]) {
    const lines = view.render(width).map(stripTerminalSequences);
    assert.equal(/Running/.test(lines.join("\n")), !hidden.includes("Status"));
    assert.equal(/0s/.test(lines.join("\n")), !hidden.includes("Time"));
    assertHiddenNotice(
      lines,
      width,
      hidden.length ? `Hidden: ${hidden.join(" · ")} · widen to show` : "",
    );
  }
});

test("task minimum layouts retain full wrapped names", () => {
  const table = createTaskTable();
  table.setRows([
    { id: "build", name: "Build terminal table\nCheck migration", status: "Running", seconds: 12 },
  ]);
  for (const width of [21, 20, 16, 15, 8, 16, 21]) {
    const lines = table.render(width);
    assertLinesWithinWidth(lines, width);
    const output = lines.slice(1).join(" ").replace(/\s+/g, " ");
    assert.match(output, /Build/);
    assert.match(output, /Check/);
  }
});

test("task view keeps status adjacent at normal and wide terminal widths", () => {
  const view = taskTableView(createTaskTable());
  for (const width of [80, 200]) {
    const lines = view.render(width).map(stripTerminalSequences);
    assert.match(lines[1], /^Build {3} Running/);
    assert.deepEqual(lines, view.render(80).map(stripTerminalSequences));
  }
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
  assertLinesWithinWidth(narrow, 40);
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
  for (const [index, line] of first.entries()) {
    const { cells } = decodeSgr(line + "!");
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
    decodeSgr(next[0] + "!")
      .cells.slice(4, 12)
      .every(c => c.fg === 34 && !c.bold),
  );
  assert.ok(
    decodeSgr(next[2] + "!")
      .cells.slice(4, 12)
      .every(c => c.fg === null && c.bold),
  );
  assert.ok(
    decodeSgr(next[3] + "!")
      .cells.slice(4, 12)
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
  const makeTheme = border => ({
    style: (value, { bold }) => (bold ? `\x1b[1m${value}\x1b[22m` : value),
    fg: (role, value) => {
      assert.equal(role, "border");
      return `\x1b[${border}m${value}\x1b[39m`;
    },
  });
  let component;
  let mounts = 0;
  let redraws = 0;
  const tui = { requestRender: () => redraws++ };
  const ui = {
    theme: makeTheme(33),
    setWidget: (_key, factory) => {
      mounts++;
      component = factory(tui, ui.theme);
    },
  };
  const ctx = { mode: "tui", ui };
  const assertStyles = (border, step) => {
    const rendered = component.render(80).join("\n");
    assert.match(rendered, /\x1b\[1m[^\x1b]*Step/);
    assert.match(rendered, new RegExp(`\\x1b\\[${border}m╭`));
    assert.match(stripTerminalSequences(rendered), new RegExp(`${step}\\s+│\\s+Updated`));
  };
  await show("", ctx);
  const mounted = component;
  assertStyles(33, 1);

  ui.theme = makeTheme(34); // Replace the object, not its methods.
  component.invalidate();
  tui.requestRender(); // Theme redraws belong to the Pi host.
  assertStyles(34, 1);
  assert.equal(redraws, 1);

  ui.theme = makeTheme(36);
  await show("", ctx); // setRows invalidates and the command requests a redraw.
  assertStyles(36, 2);
  assert.equal(component, mounted);
  assert.equal(mounts, 1);
  assert.equal(redraws, 2);
});

function initPickerHost() {
  initTheme("dark", false);
}

function pickerFixture(
  rows = screenTasks(),
  terminal = { rows: 20 },
  keys = new KeybindingsManager(TUI_KEYBINDINGS),
) {
  const results = [];
  let redraws = 0;
  const picker = createTaskPicker(
    { requestRender: () => redraws++, terminal },
    () => plainTheme,
    keys,
    row => results.push(row),
    rows,
  );
  const output = (width = 80) => picker.render(width).map(stripTerminalSequences).join("\n");
  return { picker, results, output, redraws: () => redraws };
}

test("picker keeps status adjacent at normal and wide terminal widths", () => {
  initPickerHost();
  const { picker } = pickerFixture();
  for (const width of [80, 84, 200]) {
    const lines = picker.render(width).map(stripTerminalSequences);
    const row = lines.find(line => line.includes("Task 01"));
    assert.match(row, /Task 01 {2}Running/);
  }
});

test("picker uses injected keys and matching hints without stealing sorting conflicts", () => {
  initPickerHost();
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.down": "ctrl+s",
    "tui.select.confirm": "ctrl+y",
    "tui.select.cancel": ["ctrl+x", "ctrl+c"],
  });
  const { picker, output, results } = pickerFixture(screenTasks(), { rows: 20 }, keys);
  assert.match(output(), /ctrl\+x\/ctrl\+c cancel/);
  assert.match(output(), /ctrl\+y select/);
  assert.match(output(), /ctrl\+s navigate/);
  assert.doesNotMatch(output(), /ctrl\+s sort/);
  picker.handleInput("\x13");
  assert.match(output(), /task ascending/);
  picker.handleInput("\x19");
  picker.handleInput("\x18");
  picker.handleInput("\x19");
  assert.deepEqual(results, [screenTasks()[1]]);
});

test("picker omits hints for unbound actions and singleton navigation", () => {
  initPickerHost();
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.confirm": [],
    "tui.select.cancel": [],
  });
  const { output } = pickerFixture(screenTasks().slice(0, 1), { rows: 20 }, keys);
  assert.equal(output().split("\n").at(-3).trim(), "");
});

test("picker preserves task identity through sorting, refresh and width-only resizing", () => {
  const rows = screenTasks();
  initPickerHost();
  const { picker, results, output, redraws } = pickerFixture(rows);
  picker.handleInput("\x1b[B");
  picker.handleInput("\x13");
  assert.match(output(), /task descending/);
  assert.match(output(), /Task ↓/);
  const refreshed = rows.map(row => ({ ...row, name: row.name + " refreshed" }));
  picker.updateRows(refreshed);
  for (const width of [80, 60, 80]) {
    const lines = picker.render(width);
    assertLinesWithinWidth(lines, width);
    assert.match(lines.map(stripTerminalSequences).join("\n"), /Task 02 refreshed/);
    assert.ok(lines.length <= 18, "framed five-row picker fits a 20-row terminal with margins");
  }
  picker.handleInput("\r");
  assert.deepEqual(results, [refreshed[1]]);
  assert.ok(redraws() >= 3);
});

test("picker delegates focus and navigation and closes only once on cancellation or disposal", () => {
  initPickerHost();
  const { picker, results, output } = pickerFixture();
  assert.equal(picker.capturesViewportInput, true);
  picker.focused = false;
  assert.equal(output().split("\n").at(-3).trim(), "", "unfocused input has no actionable hints");
  picker.handleInput("\x1b[B");
  picker.handleInput("\r");
  assert.deepEqual(results, []);
  picker.focused = true;
  picker.handleInput("\r");
  picker.handleInput("\x1b");
  assert.deepEqual(results, [screenTasks()[0]]);

  const canceled = pickerFixture();
  canceled.picker.handleInput("\x1b");
  canceled.picker.handleInput("\r");
  assert.deepEqual(canceled.results, [undefined]);
  const disposed = pickerFixture();
  disposed.picker.dispose();
  disposed.picker.handleInput("\r");
  disposed.picker.updateRows([]);
  assert.deepEqual(disposed.results, []);
});

test("picker renders single-line tasks, statuses, and empty state with usable cancellation", () => {
  initPickerHost();
  const { picker, output, results } = pickerFixture();
  assert.ok(screenTasks().every(row => !row.name.includes("\n")));
  assert.match(output(), /Running/);
  assert.match(output(), /Queued/);
  assert.match(output(), /Done/);
  picker.updateRows([]);
  const empty = output();
  assert.doesNotMatch(empty, /navigate|enter select|ctrl\+s sort/);
  assert.match(empty, /cancel/);
  picker.handleInput("\r");
  assert.deepEqual(results, []);
  picker.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("picker filters typed text, edits it, and retains matching selection through refresh and sort", () => {
  initPickerHost();
  const { picker, output, results } = pickerFixture();
  picker.handleInput("\x1b[B"); // Task 02 is still a match for 0.
  picker.handleInput("0");
  assert.match(output(), /Task picker · 2\/11/);
  assert.match(output(), /→ Task 02/);
  picker.handleInput("\x13");
  assert.match(output(), /→ Task 02/);
  picker.updateRows(screenTasks().map(row => ({ ...row, seconds: 99 })));
  picker.handleInput("\x7f");
  assert.match(output(), /Task picker · 23\/24/);
  const height = picker.render(80).length;
  picker.handleInput("Task 01");
  assert.match(output(), /Task picker · 1\/1/);
  assert.equal(picker.render(80).length, height, "one match keeps the centred panel stable");
  picker.handleInput("\x1b");
  picker.handleInput("s"); // Printable letters filter, including the old sort letter.
  assert.match(output(), /task descending/);
  picker.handleInput("zzzz");
  assert.match(output(), /No matching rows/);
  assert.equal(picker.render(80).length, height, "empty results keep the centred panel stable");
  assert.doesNotMatch(output(), /enter select/);
  picker.handleInput("\x1b"); // Clear, do not close.
  assert.deepEqual(results, []);
  assert.doesNotMatch(output(), /No matching rows/);
  picker.handleInput("\x03");
  assert.deepEqual(results, [undefined]);
});

test("picker frames 80/60-column and short screens, shedding optional hints first", () => {
  const terminal = { rows: 20 };
  initPickerHost();
  const { picker, output, results } = pickerFixture(screenTasks(), terminal);
  for (const height of [20, 16, 14, 20]) {
    terminal.rows = height;
    for (const width of [80, 60]) {
      const lines = output(width).split("\n");
      assert.ok(lines.length <= height - 2);
      assert.match(lines[0], /^─+$/);
      assert.equal(lines[1], "");
      assert.match(lines[2], /^ Task picker · 1\/24 · task ascending$/);
      assert.equal(lines[3], "");
      assert.match(lines[4], /^ Filter:/);
      assert.match(lines[5], /^ {3}Task ↑/);
      assert.equal(lines.at(-4), "");
      assert.match(
        lines.at(-3),
        /^ ↑↓ navigate {2}(ctrl\+s sort {2})?enter select {2}escape\/ctrl\+c cancel/,
      );
      assert.equal(lines.at(-2), "");
      assert.match(lines.at(-1), /^─+$/);
      assertLinesWithinWidth(lines, width);
      assert.equal(lines.at(-3).includes("ctrl+s sort"), width === 80);
    }
  }
  assert.match(output(24).split("\n").at(-3), /cancel/);
  terminal.rows = 10;
  assert.match(output(), /enlarge terminal/);
  picker.handleInput("\r"); // No invisible confirmation in recovery mode.
  assert.deepEqual(results, []);
  picker.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("picker command distinguishes chosen task from cancellation and reopens fresh", async () => {
  initPickerHost();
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
          const keys = new KeybindingsManager(TUI_KEYBINDINGS);
          component = factory({ requestRender() {} }, plainTheme, keys, result => {
            completions++;
            component.dispose();
            resolve(result);
          });
        }),
    },
  };
  const first = open("", ctx);
  component.handleInput("\x1b[B");
  component.render(80);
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

test("picker responsive minima include its selection gutter", () => {
  const terminal = { rows: 20 };
  initPickerHost();
  const { picker } = pickerFixture(screenTasks(), terminal);
  for (const width of [24, 23, 22, 18, 17, 18, 23]) {
    for (const height of [14, 16, 20]) {
      terminal.rows = height;
      assert.ok(
        picker.render(width).length <= height - 2,
        "hidden-column notice fits the screen budget",
      );
    }
    const lines = picker.render(width).map(stripTerminalSequences);
    assertLinesWithinWidth(lines, width);
    const header = lines.find(line => /Task ↑/.test(line)) ?? "";
    assert.equal(/Status/.test(header), width >= 19);
    assert.equal(/Time/.test(header), width >= 24);
    assert.equal(
      lines.some(line => line.startsWith(" Hidden:")),
      width < 24,
    );
  }
});

function pickerMouse(type, x, y, extra = {}) {
  return {
    type,
    button: "left",
    x,
    y,
    screenX: x + 7,
    screenY: y + 3,
    width: 80,
    height: 18,
    shift: false,
    alt: false,
    ctrl: false,
    ...extra,
  };
}

test("picker routes offset row clicks without repaint and forwards host focus", () => {
  initPickerHost();
  const { picker, results } = pickerFixture();
  picker.focused = false;
  const lines = picker.render(80).map(stripTerminalSequences);
  assert.ok(lines.some(line => line.includes(CURSOR_MARKER)) === false);
  const y = lines.findIndex(line => line.includes("Task 03"));
  assert.ok(y > 5);
  assert.deepEqual(picker.handleMouse(pickerMouse("press", 1, y)), { handled: true, focus: true });
  picker.focused = true; // Pi focuses the delegating wrapper from the result.
  assert.equal(picker.focused, true);
  assert.ok(picker.render(80).some(line => line.includes(CURSOR_MARKER)));
  // A second target exercises press/click without any intervening render.
  const nextY = lines.findIndex(line => line.includes("Task 04"));
  picker.handleMouse(pickerMouse("press", 1, nextY));
  assert.equal(picker.handleMouse(pickerMouse("click", 1, nextY)).handled, true);
  assert.deepEqual(results, [screenTasks()[3]]);
  assert.equal(picker.handleMouse(pickerMouse("press", 1, y)), undefined);
});

test("picker routes wheel results and ignores framing and outside hits", () => {
  initPickerHost();
  const { picker, output, results } = pickerFixture();
  const lines = output().split("\n");
  const y = lines.findIndex(line => line.includes("Task 02"));
  for (const [x, row] of [
    [0, y],
    [80, y],
    [1, 0],
    [1, 4],
    [1, 5],
    [1, lines.length - 1],
  ]) {
    assert.equal(picker.handleMouse(pickerMouse("press", x, row)), undefined);
  }
  const result = picker.handleMouse(pickerMouse("wheel", 1, y, { button: "none", wheelDelta: 1 }));
  assert.equal(result.handled, true);
  assert.notEqual(result.render, false);
  assert.match(output(), /→ Task 02/);
  picker.handleInput("\r");
  assert.deepEqual(results, [screenTasks()[1]]);
});

test("picker clears mouse routing in recovery, zero width and disposal", () => {
  initPickerHost();
  const terminal = { rows: 20 };
  const { picker, output, results } = pickerFixture(screenTasks(), terminal);
  const y = output()
    .split("\n")
    .findIndex(line => line.includes("Task 02"));
  const press = () => picker.handleMouse(pickerMouse("press", 1, y));
  terminal.rows = 10;
  assert.equal(press(), undefined, "current terminal height blocks stale routing before render");
  output();
  terminal.rows = 20;
  assert.equal(press(), undefined);
  output();
  assert.equal(press().handled, true);
  picker.render(0);
  assert.equal(press(), undefined);
  output();
  picker.dispose();
  assert.equal(press(), undefined);
  picker.render(80);
  assert.equal(press(), undefined);
  assert.deepEqual(results, []);
});

test("fullscreen dispatch reaches the composed picker for wheel, focus and same-frame clicks", t => {
  initPickerHost();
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
  const chosen = [];
  const tasks = screenTasks();
  const picker = createTaskPicker(
    tui,
    () => plainTheme,
    new KeybindingsManager(TUI_KEYBINDINGS),
    row => chosen.push(row),
    tasks,
  );
  picker.focused = false;
  const render = picker.render;
  let renders = 0;
  picker.render = width => {
    renders++;
    return render(width);
  };
  tui.setLayoutRoot(picker);
  tui.start();
  tui.renderNow();
  const screen = () => tui.getScreenLines().map(stripTerminalSequences);
  const wheelY = screen().findIndex(line => line.includes("Task 02"));
  input(`\x1b[<65;2;${wheelY + 1}M`);
  tui.renderNow();
  assert.ok(screen().some(line => /•.*Task 02/.test(line)));
  const clickY = screen().findIndex(line => line.includes("Task 04"));
  assert.ok(clickY > 0);
  const painted = renders;
  input(`\x1b[<0;2;${clickY + 1}M`);
  assert.equal(picker.focused, true, "the host applies focus to the wrapper and its children");
  assert.deepEqual(chosen, []);
  input(`\x1b[<0;2;${clickY + 1}m`);
  assert.equal(renders, painted, "press/release/click run before the scheduled repaint");
  assert.deepEqual(chosen, [tasks[3]]);
});
