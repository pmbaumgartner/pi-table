import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
const { default: extension, todoResultView } = await createJiti(import.meta.url).import("../examples/tool-result.ts");
const theme = { fg: (_token, text) => text };
const todos = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, text: `Unique${i} full\nvalue ${"界".repeat(100)}`, done: i < 3 }));
const details = { action: "list", todos };
const plain = (view, width = 80) => view.render(width).map(stripTerminalSequences).join("\n");

test("collapsed counts and bounded responsive expanded preview retain domain data", () => {
  const before = JSON.stringify(details);
  const collapsed = todoResultView(details, false, false, false, "call1", theme, "");
  assert.match(plain(collapsed), /Todos list: Done · 8 todos · 3 done/);
  assert.equal(collapsed.render(80).length, 1);
  assert.doesNotMatch(plain(collapsed), /Unique/);
  const view = todoResultView(details, true, false, false, "call1", theme, "");
  for (const width of [120, 80, 60, 59, 20, 19, 9, 0, 80]) {
    const lines = view.render(width);
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    assert.ok(lines.length <= 10, "one physical line per preview row");
    if (width >= 60) {
      const output = plain(view, width);
      assert.match(output, /3 rows omitted/);
      assert.match(output, /\/table-todo-detail/);
      assert.match(output, /Unique4/);
      assert.doesNotMatch(output, /Unique5/);
      assert.match(output, /State/);
    }
    if (width === 59) assert.doesNotMatch(plain(view, width), /State/);
  }
  view.invalidate();
  assert.equal(JSON.stringify(details), before);
});

test("partial, failed, unavailable and empty states are honest; invalidation refreshes theme", () => {
  assert.match(plain(todoResultView(details, true, true, false, "c", theme, "")), /Updating/);
  assert.match(plain(todoResultView(details, true, true, false, "c", theme, "")), /after final result/);
  assert.match(plain(todoResultView(undefined, true, false, true, "c", theme, "Execution failed")), /Failed.*counts unavailable/);
  assert.match(plain(todoResultView(undefined, true, false, true, "c", theme, "Execution failed")), /Execution failed/);
  assert.match(plain(todoResultView({ action: "list", todos: [], error: "Denied" }, true, false, false, "c", theme, "")), /Denied/);
  assert.match(plain(todoResultView({ action: "list", todos: [] }, true, false, false, "c", theme, "")), /No todos/);
  let color = "\x1b[31m";
  const activeTheme = { fg: (_token, text) => `${color}${text}\x1b[39m` };
  const view = todoResultView(details, true, false, false, "c", activeTheme, "");
  assert.ok(view.render(80).some(line => line.includes("\x1b[31m")));
  color = "\x1b[32m";
  view.invalidate();
  assert.ok(view.render(80).every(line => !line.includes("\x1b[31m")));
});

test("explicit renderer preserves other tools/actions; detail command retrieves all full values by branch result ID", async () => {
  let resolve, command;
  extension({ registerToolRenderer: fn => { resolve = fn; }, registerCommand: (_name, definition) => { command = definition; } });
  const existing = { renderResult: () => ({ render: () => ["existing"], invalidate() {} }) };
  assert.equal(resolve("read", () => existing), existing);
  const renderer = resolve("todo", () => existing);
  assert.equal(plain(renderer.renderResult({ details: { action: "add", todos }, content: [] }, {}, theme, { args: { action: "add" } })), "existing");
  const entry = (id, d) => ({ type: "message", message: { role: "toolResult", toolName: "todo", toolCallId: id, details: d } });
  let seen;
  const ctx = { hasUI: true, sessionManager: { getBranch: () => [entry("old", details), entry("new", { action: "list", todos: [] })] },
    ui: { editor: async (_title, prefill) => { seen = JSON.parse(prefill); return "discard me"; }, notify: () => { seen = "not found"; } } };
  await command.handler("old", ctx);
  assert.deepEqual(seen, details);
  assert.equal(seen.todos[7].text, todos[7].text);
  await command.handler("", ctx);
  assert.deepEqual(seen.todos, []);
  await command.handler("missing", ctx);
  assert.equal(seen, "not found");
  await assert.rejects(command.handler("", { ...ctx, hasUI: false }), /non-UI consumers/);
});
