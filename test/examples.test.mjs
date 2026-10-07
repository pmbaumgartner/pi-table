import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";

const jiti = createJiti(import.meta.url);
const { default: widgetExample } = await jiti.import("../examples/widget.ts");
const { default: screenExample } = await jiti.import("../examples/custom-screen.ts");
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
