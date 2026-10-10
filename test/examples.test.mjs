import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { Table } from "../dist/index.js";

const jiti = createJiti(import.meta.url);
const { default: widgetExample } = await jiti.import("../examples/widget.ts");
const { default: screenExample } = await jiti.import("../examples/custom-screen.ts");
const { taskTheme } = await jiti.import("../examples/task-table.ts");
const plainTheme = { style: text => text, fg: (_color, text) => text };
const text = component => component.render(80).map(stripTerminalSequences).join("\n");

function registration(extension) {
  const commands = new Map();
  const events = new Map();
  extension({
    registerCommand: (name, command) => commands.set(name, command.handler),
    on: (name, handler) => { events.set(name, handler); return () => events.delete(name); },
  });
  return { commands, events };
}

test("live row-value styling emphasizes only statuses and isolates multiline segments", () => {
  const calls = [];
  const makeTheme = offset => ({
    fg: (role, value) => {
      calls.push([role, value, false]);
      return `\x1b[${{ muted: 31, accent: 32, success: 33 }[role] + offset}m${value}`;
    },
    style: (value, { fg, bold }) => {
      calls.push([fg, value, bold]);
      return `\x1b[${{ muted: 31, accent: 32, success: 33 }[fg] + offset};1m${value}`;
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
    ["accent", "Running ", true], ["success", "Done    ", false],
  ]);
  // Interpret the intentionally unclosed test styles at each visible character.
  const states = line => {
    let fg = null, bold = false;
    const result = [];
    for (const token of (line + "!").match(/\x1b\[[\d;]*m|[^\x1b]/gu)) {
      if (token.startsWith("\x1b")) {
        for (const code of token.slice(2, -1).split(";").map(Number)) {
          if (code === 0) { fg = null; bold = false; }
          else if (code === 1) bold = true;
          else if (code >= 30 && code <= 37) fg = code;
        }
      } else result.push({ fg, bold });
    }
    return result;
  };
  for (const [index, line] of first.entries()) {
    const cells = states(line);
    assert.ok(cells.slice(0, 4).concat(cells.slice(12)).every(c => c.fg === null && !c.bold));
    assert.ok(cells.slice(4, 12).every(c => c.fg === [31, 31, 32, 33][index] && c.bold === (index === 2)));
  }
  active = makeTheme(3);
  table.invalidate(); // No callback replacement: the same accessor sees the new theme.
  const next = table.render(15);
  assert.deepEqual(next.map(stripTerminalSequences), first.map(stripTerminalSequences));
  assert.ok(states(next[2]).slice(4, 12).every(c => c.fg === 35 && c.bold));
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
  for (const width of [0, 20, 46, 80]) {
    assert.ok(component.render(width).every(line => visibleWidth(line) <= width));
  }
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

test("inspection owns bounded paging, sorting, completion and fresh reopening", async () => {
  const { commands } = registration(screenExample);
  let component;
  let complete;
  let completions = 0;
  let renders = 0;
  let notifications = 0;
  const bindings = {
    getKeys: action => [action],
    matches: (data, action) => data === action,
  };
  const ui = {
    theme: plainTheme,
    custom: factory => new Promise(resolve => {
      complete = () => { completions++; component.dispose(); resolve(); };
      component = factory({ requestRender: () => renders++ }, plainTheme, bindings, complete);
    }),
    notify: () => notifications++,
  };
  const ctx = { mode: "tui", ui };
  const open = commands.get("table-screen");
  const pending = open("", ctx);
  assert.match(text(component), /page 1\/4/);
  assert.match(text(component), /Task 01/);
  assert.doesNotMatch(text(component), /Task 07/);
  component.handleInput("n");
  assert.match(text(component), /page 2\/4/);
  component.handleInput("p");
  assert.match(text(component), /page 1\/4/);
  component.handleInput("tui.select.pageDown");
  assert.match(text(component), /page 2\/4/);
  assert.match(text(component), /Task 07/);
  for (let i = 0; i < 10; i++) component.handleInput("tui.select.pageDown");
  assert.match(text(component), /page 4\/4/);
  component.handleInput("s");
  assert.match(text(component), /page 1\/4.*time descending/);
  assert.ok(text(component).indexOf("Task 23") < text(component).indexOf("Task 05"));
  component.handleInput("s");
  for (let i = 0; i < 5; i++) component.handleInput("tui.select.pageUp");
  assert.match(text(component), /page 1\/4.*task order/);
  ui.theme = { style: value => `\x1b[32m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(component.render(80).some(line => line.includes("\x1b[32m")));
  for (const width of [0, 20, 46, 80]) {
    assert.ok(component.render(width).every(line => visibleWidth(line) <= width));
  }
  component.handleInput("tui.select.cancel");
  component.handleInput("tui.select.cancel");
  await pending;
  assert.equal(completions, 1);
  assert.equal(notifications, 1);
  const renderCount = renders;
  component.handleInput("tui.select.pageDown");
  assert.equal(renders, renderCount, "closed screen ignores late input");
  const reopened = open("", ctx);
  assert.match(text(component), /page 1\/4.*task order/);
  component.handleInput("tui.select.cancel");
  await reopened;
  assert.equal(completions, 2);
  await open("", { mode: "rpc", ui });
  assert.equal(completions, 2);
});
