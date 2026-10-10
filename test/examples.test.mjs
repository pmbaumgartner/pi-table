import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { KeybindingsManager, TUI_KEYBINDINGS, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { Table } from "../dist/index.js";

const jiti = createJiti(import.meta.url);
const { default: widgetExample } = await jiti.import("../examples/widget.ts");
const { default: screenExample } = await jiti.import("../examples/custom-screen.ts");
const { taskTheme, createTaskTable, taskTableView } = await jiti.import("../examples/task-table.ts");
const { fitTablePages } = await jiti.import("../examples/height-paging.ts");
const plainTheme = { style: text => text, fg: (_color, text) => text };
const text = component => component.render(80).map(stripTerminalSequences).join("\n");

function checkResponsive(component, primary) {
  // Cross both boundaries down and back; headers must recover with the rows.
  for (const width of [200, 120, 80, 79, 60, 40, 39, 20, 9, 0, 40, 80, 120, 200]) {
    const lines = component.render(width);
    assert.ok(lines.every(line => visibleWidth(line) <= width), `bounded at ${width}`);
    const plain = lines.map(stripTerminalSequences).join("\n");
    if (width >= 10) {
      assert.match(plain, primary);
      assert.doesNotMatch(plain, /Needs width \d+/);
      const header = lines.map(stripTerminalSequences).find(line => /\bTask\b/.test(line) && !/inspection/.test(line));
      assert.ok(header);
      assert.equal(/\bStatus\b/.test(header), width >= 40);
      assert.equal(/\bTime\b/.test(header), width >= 80);
    } else if (width === 0) assert.deepEqual(lines, []);
    else assert.match(plain, /^Needs/m);
  }
}

test("task view caps reading width without capping the underlying Table", () => {
  const table = createTaskTable();
  const view = taskTableView(table);
  const capped = view.render(100);
  assert.deepEqual(view.render(200), capped);
  assert.ok(capped.every(line => visibleWidth(line) <= 100));
  assert.match(capped.join("\n"), /Build\s+Running\s+0s/);
  assert.ok(table.render(200).some(line => visibleWidth(line) === 200),
    "core expand remains consumer-controlled");
  checkResponsive(view, /Build/);
});

test("responsive view preserves multiline names, compact ellipsis and render caching", () => {
  let headers = 0;
  const table = createTaskTable({ header: value => { headers++; return value; } });
  const view = taskTableView(table);
  table.setRows([{
    name: "Build the terminal table with readable wrapped task information\n第二行",
    status: "Running late",
    seconds: 123456,
  }]);
  const wide = view.render(80).map(stripTerminalSequences).join("\n");
  assert.match(wide, /Runnin…/);
  assert.match(wide, /123…/);
  assert.match(wide, /第二行/);
  const count = headers;
  view.render(80);
  assert.equal(headers, count, "same-width rendering does not reinstall columns");
  const narrow = view.render(40);
  assert.ok(narrow.length > view.render(80).length, "primary names wrap at narrow widths");
  assert.match(narrow.map(stripTerminalSequences).join("\n"), /第二行/);
  assert.ok(narrow.every(line => visibleWidth(line) <= 40));
  assert.equal(view.render(9).map(stripTerminalSequences).join("\n"), "Needs wi…");
  assert.equal(view.render(80).map(stripTerminalSequences).join("\n"), wide);
  table.setRows([{ name: "New task", status: "Done", seconds: 4 }]);
  assert.match(view.render(40).map(stripTerminalSequences).join("\n"), /New task\s+Done/);
});

function registration(extension) {
  const commands = new Map();
  const events = new Map();
  extension({
    registerCommand: (name, command) => commands.set(name, command.handler),
    on: (name, handler) => { events.set(name, handler); return () => events.delete(name); },
  });
  return { commands, events };
}

for (const [extension, command] of [[widgetExample, "table-demo"], [screenExample, "table-screen"]]) {
  test(`${command} warns outside the terminal UI when UI is available`, async () => {
    const { commands } = registration(extension);
    const notifications = [];
    await commands.get(command)("", {
      mode: "rpc", hasUI: true,
      ui: { notify: (...args) => notifications.push(args) },
    });
    assert.deepEqual(notifications, [[`/${command} needs the terminal UI`, "warning"]]);
  });

  test(`${command} safely returns outside the terminal UI without UI`, async () => {
    const { commands } = registration(extension);
    for (const mode of ["rpc", "json", "print"]) {
      await commands.get(command)("", {
        mode, hasUI: false,
        get ui() { assert.fail("must not access UI when unavailable"); },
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
      return fg === undefined ? `\x1b[1m${value}\x1b[22m`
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
      { name: "x\ny", status: "Queued", seconds: 0 },
      { name: "z", status: "Running", seconds: 1 },
      { name: "w", status: "Done", seconds: 4 },
    ],
    theme: taskTheme(() => active), showHeader: false, padding: 0,
  });
  const first = table.render(15);
  assert.deepEqual(first.map(stripTerminalSequences), [
    "x   Queued  0s ", "y              ", "z   Running 1s ", "w   Done    4s ",
  ]);
  assert.deepEqual(calls, [
    ["muted", "Queued  ", false], ["muted", "        ", false],
    [undefined, "Running ", true], ["success", "Done    ", false],
  ]);
  // Interpret the self-closing test styles at each visible character.
  const states = line => {
    let fg = null, bold = false;
    const result = [];
    for (const token of (line + "!").match(/\x1b\[[\d;]*m|[^\x1b]/gu)) {
      if (token.startsWith("\x1b")) {
        for (const code of token.slice(2, -1).split(";").map(Number)) {
          if (code === 0) { fg = null; bold = false; }
          else if (code === 1) bold = true;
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
    assert.ok(cells.slice(0, 4).concat(cells.slice(12)).every(c => c.fg === null && !c.bold));
    assert.ok(cells.slice(4, 12).every(c => c.fg === [31, 31, null, 33][index] && c.bold === (index === 2)));
  }
  active = makeTheme(3);
  table.invalidate(); // No callback replacement: the same accessor sees the new theme.
  const next = table.render(15);
  assert.deepEqual(next.map(stripTerminalSequences), first.map(stripTerminalSequences));
  assert.ok(states(next[0]).slice(4, 12).every(c => c.fg === 34 && !c.bold));
  assert.ok(states(next[2]).slice(4, 12).every(c => c.fg === null && c.bold));
  assert.ok(states(next[3]).slice(4, 12).every(c => c.fg === 36 && !c.bold));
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

test("height paging fits complete multiline rows and frame, isolating oversized rows", () => {
  const rows = ["a\nb", "c", "too\ntall\nfor\nthis\npage", "d"];
  const table = new Table({
    columns: [{ id: "name", header: "H\nH", width: 4, value: row => row }],
    rows, border: "rounded", showRowSeparators: true, padding: 0,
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

test("inspection fits host height, pages, sorts, closes and reopens", async () => {
  initTheme("dark", false);
  const { commands } = registration(screenExample);
  let component;
  let complete;
  let completions = 0;
  let renders = 0;
  let notifications = 0;
  const bindings = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.pageUp": "ctrl+u",
    "tui.select.pageDown": "ctrl+d",
    "tui.select.cancel": "ctrl+x",
  });
  const terminal = { columns: 80, rows: 14 };
  let viewport;
  let overlayWidth;
  const draw = (width = terminal.columns) => {
    terminal.columns = width;
    viewport(width, terminal.rows);
    return component.render(width);
  };
  const ui = {
    theme: plainTheme,
    custom: (factory, options) => new Promise(resolve => {
      assert.equal(options.overlay, true);
      viewport = options.overlayOptions.visible;
      overlayWidth = options.overlayOptions.width;
      complete = () => { completions++; component.dispose(); resolve(); };
      component = factory({ terminal, requestRender: () => renders++ }, plainTheme, bindings, complete);
    }),
    notify: () => notifications++,
  };
  const screenText = () => draw(80).map(stripTerminalSequences).join("\n");
  const ctx = { mode: "tui", ui };
  const open = commands.get("table-screen");
  const pending = open("", ctx);
  assert.equal(overlayWidth, 100, "host overlay geometry uses the shared reading cap");
  const firstDraw = component.render(76);
  assert.deepEqual(draw(80), firstDraw, "initial measurement already subtracts overlay insets");
  const ordinary = draw(104);
  assert.deepEqual(draw(200), ordinary, "wide viewport shares caption, controls and page geometry");
  assert.ok(ordinary.every(line => visibleWidth(line) <= 100));
  component.handleInput("\x04");
  const secondPage = draw(104);
  assert.match(secondPage.join("\n"), /Multiline task detail/);
  assert.deepEqual(draw(200), secondPage, "paging and rendering agree at the capped width");
  component.handleInput("\x15");
  for (const width of [200, 120, 80, 60]) {
    const lines = draw(width).map(stripTerminalSequences);
    const header = lines.find(line => /\bStatus\b/.test(line));
    assert.ok(header);
    assert.equal(/\bTime\b/.test(header), width >= 84);
    assert.ok(lines.length <= Math.max(1, terminal.rows - 2));
    assert.ok(lines.every(line => visibleWidth(line) <= Math.min(Math.max(1, width - 4), 100)));
  }
  const initial = draw(80);
  const copy = component.render(80);
  copy.length = 0;
  assert.deepEqual(component.render(80), initial, "render returns defensive prepared output");
  terminal.columns = 40;
  terminal.rows = 34;
  assert.deepEqual(component.render(80), initial, "render alone does not change prepared viewport");
  terminal.rows = 14;
  assert.ok(draw(0).every(line => visibleWidth(line) <= 1));
  const narrow = draw(40).map(stripTerminalSequences);
  const expectedHint = "ctrl+x close  s sort: task ascending";
  assert.equal(narrow.at(-2), stripTerminalSequences(expectedHint));
  assert.equal(narrow.filter(line => /ctrl\+[udx]/.test(line)).length, 1, "hints stay on one row at 40 columns");
  assert.equal(narrow.length, 11, "margins, caption, two rules and hints leave six whole task rows");
  assert.match(narrow.at(-3), /Task 06/);
  assert.ok(component.render(40).every(line => visibleWidth(line) <= 40));
  draw(80);
  assert.match(screenText(), /page 1\/4/);
  assert.match(screenText(), /Task 01/);
  assert.doesNotMatch(screenText(), /Task 07/);
  assert.match(screenText(), /ctrl\+x close  s sort: task ascending  ctrl\+u previous  ctrl\+d next/);
  component.handleInput("\x04");
  assert.match(screenText(), /page 2\/4/);
  assert.match(screenText(), /Multiline task detail/);
  component.handleInput("\x15");
  assert.match(screenText(), /page 1\/4/);
  component.handleInput("\x04");
  assert.match(screenText(), /page 2\/4/);
  assert.match(screenText(), /Task 07/);
  for (let i = 0; i < 30; i++) { component.handleInput("\x04"); screenText(); }
  assert.match(screenText(), /page 4\/4/);
  terminal.rows = 34;
  assert.match(screenText(), /page 1\/1/, "resize clamps the selected page before rendering");
  terminal.rows = 14;
  assert.match(screenText(), /page 1\/4/);
  component.handleInput("\x04");
  component.handleInput("s");
  assert.match(screenText(), /^─+\ntask ascending/);
  assert.match(screenText(), /page 1\/4/);
  assert.match(screenText(), /Task 01/);
  component.handleInput("s");
  assert.match(screenText(), /^─+\ntask descending/);
  assert.match(screenText(), /page 1\/\d+/);
  assert.ok(screenText().indexOf("Task 24") < screenText().indexOf("Task 23"));
  component.handleInput("s");
  assert.match(screenText(), /^─+\ntime ascending/);
  assert.match(screenText(), /page 1\/\d+/);
  assert.ok(screenText().indexOf("Task 01") < screenText().indexOf("Task 10"));
  draw(40); // Time is hidden, but its full sorting definition remains available.
  component.handleInput("s");
  const hiddenTimeSort = draw(40).map(stripTerminalSequences).join("\n");
  assert.doesNotMatch(hiddenTimeSort, /\bTime\b/);
  assert.match(hiddenTimeSort, /^─+\ntime descending · page 1/);
  assert.ok(hiddenTimeSort.includes("Task 23") && hiddenTimeSort.includes("Task 05"));
  assert.ok(hiddenTimeSort.indexOf("Task 23") < hiddenTimeSort.indexOf("Task 05"));
  assert.match(screenText(), /page 1\/\d+/);
  assert.ok(screenText().indexOf("Task 23") < screenText().indexOf("Task 05"));
  const sortedNames = [];
  let previousCaption;
  while (true) {
    const rendered = screenText();
    const caption = rendered.split("\n")[1];
    if (caption === previousCaption) break;
    previousCaption = caption;
    sortedNames.push(...rendered.matchAll(/Task (\d{2})/g));
    component.handleInput("\x04");
  }
  const expected = Array.from({ length: 24 }, (_, i) => i + 1)
    .sort((a, b) => ((b - 1) * 7) % 31 - ((a - 1) * 7) % 31);
  assert.deepEqual(sortedNames.map(match => Number(match[1])), expected,
    "every page partitions the globally numeric-sorted dataset exactly once");
  component.handleInput("s");
  assert.match(screenText(), /page 1\/4/);
  for (let i = 0; i < 5; i++) component.handleInput("\x15");
  assert.match(screenText(), /page 1\/4/);
  ui.theme = { style: value => `\x1b[32m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(draw(80)[1].includes("\x1b[32m"), "caption rebuilds from the live theme on invalidation");
  for (const [width, height] of [[200, 12], [120, 12], [80, 12], [60, 12], [40, 12], [20, 8], [9, 8], [80, 2], [80, 1], [80, 30]]) {
    terminal.rows = height;
    const lines = draw(width);
    assert.ok(lines.length <= Math.max(1, height - 2));
    assert.ok(lines.every(line => visibleWidth(line) <= Math.min(Math.max(1, width - 4), 100)));
    if (width >= 20) assert.match(lines.map(stripTerminalSequences).join("\n"), /ctrl\+x close/);
    if (width >= 20 && height >= 12) assert.match(lines.join("\n"), /Task 01/);
  }
  assert.match(screenText(), /Task 01/);
  terminal.rows = 4;
  assert.match(draw(80).join("\n"), /Resize to view tasks/);
  terminal.rows = 1;
  assert.ok(draw(1).every(line => visibleWidth(line) <= 1));
  terminal.rows = undefined;
  assert.match(screenText(), /host height unavailable/);
  terminal.rows = 14;
  draw(40);
  ui.theme = { style: value => `\x1b[35m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(draw(40)[1].includes("\x1b[35m"), "narrow caption uses the replacement theme");
  assert.ok(draw(80).some(line => line.includes("\x1b[35m")));
  component.handleInput("\x18");
  component.handleInput("\x18");
  await pending;
  assert.equal(completions, 1);
  assert.equal(notifications, 1);
  const renderCount = renders;
  const closedLines = component.render(80);
  viewport(20, 2);
  component.invalidate();
  assert.deepEqual(component.render(80), closedLines, "late viewport and invalidation leave disposed screen alone");
  component.handleInput("\x04");
  assert.equal(renders, renderCount, "closed screen ignores late input");
  const reopened = open("", ctx);
  assert.match(screenText(), /page 1\/4/);
  terminal.rows = 1;
  draw(0);
  component.handleInput("\x18");
  await reopened;
  assert.equal(completions, 2);
  await open("", { mode: "rpc", ui });
  assert.equal(completions, 2);
});

test("inspection reserves full default and multiple cancel hints before secondary actions", async () => {
  initTheme("dark", false);
  for (const keys of [undefined, ["escape", "ctrl+x", "ctrl+c"]]) {
    const bindings = new KeybindingsManager(TUI_KEYBINDINGS,
      keys ? { "tui.select.cancel": keys } : {});
    const close = `${bindings.getKeys("tui.select.cancel").join("/")} close`;
    let component;
    let viewport;
    const pending = registration(screenExample).commands.get("table-screen")("", {
      mode: "tui", ui: { theme: plainTheme, notify: () => {},
        custom: (factory, options) => new Promise(resolve => {
          viewport = options.overlayOptions.visible;
          component = factory({ terminal: { columns: 80, rows: 14 }, requestRender: () => {} },
            plainTheme, bindings, resolve);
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
