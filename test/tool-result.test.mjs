import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { stripTerminalSequences, visibleWidth, truncateToWidth } from "@earendil-works/pi-tui";
const {
  default: extension,
  todoResultView,
  todoColumnLayout,
} = await createJiti(import.meta.url).import("../examples/tool-result.ts");
const theme = { fg: (_token, text) => text };
const todos = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  text: `Unique${i} full\nvalue ${"界".repeat(100)}`,
  done: i < 3,
}));
const details = { action: "list", todos };
const plain = (view, width = 80) => view.render(width).map(stripTerminalSequences).join("\n");

test("todo column layouts describe omitted fields and restore full values on growth", () => {
  const full = todoColumnLayout(60);
  const view = todoResultView(
    {
      action: "list",
      todos: [
        { id: 42, text: "Review staging deployment", done: true },
        { id: 43, text: "Review production deployment\nCheck database migration", done: false },
        { id: 123456, text: "Publish release notes", done: false },
      ],
    },
    true,
    false,
    false,
    "c",
    theme,
    "",
  );
  for (const [width, hidden] of [
    [41, []],
    [40, []],
    [39, ["Completion"]],
    [29, ["Completion"]],
    [28, ["Completion"]],
    [27, ["ID", "Completion"]],
    [28, ["Completion"]],
    [29, ["Completion"]],
    [39, ["Completion"]],
    [40, []],
    [41, []],
  ]) {
    const layout = todoColumnLayout(width);
    assert.deepEqual(layout.hiddenLabels, hidden);
    assert.deepEqual(
      full.columns.filter(column => !layout.columns.includes(column)).map(column => column.header),
      hidden,
    );
    assert.equal(todoColumnLayout(width >= 40 ? 100 : width >= 28 ? 30 : 12), layout);
    const lines = view.render(width).map(stripTerminalSequences);
    assert.equal(/42/.test(lines[2]), !hidden.includes("ID"));
    assert.equal(/Done/.test(lines[2]), !hidden.includes("Completion"));
    assert.match(lines[2], /Review staging/);
    assert.match(lines[3], /Review production/);
    assert.match(lines[4], /Publish release/);
    assert.equal(lines.length, hidden.length ? 9 : 8, "only the hidden-column notice adds a line");
    assert.deepEqual(
      lines.filter(line => line.startsWith("Hidden:")),
      hidden.length
        ? [
            stripTerminalSequences(
              truncateToWidth(`Hidden: ${hidden.join(" · ")} · widen to show`, width),
            ),
          ]
        : [],
    );
  }
  assert.equal(todoColumnLayout(80), full);
});

test("collapsed counts and bounded responsive expanded preview retain domain data", () => {
  const before = JSON.stringify(details);
  const collapsed = todoResultView(details, false, false, false, "call1", theme, "");
  assert.match(plain(collapsed), /Todos list: Done · 8 todos · 3 done/);
  assert.equal(collapsed.render(80).length, 1);
  assert.doesNotMatch(plain(collapsed), /Unique/);
  const view = todoResultView(details, true, false, false, "call1", theme, "");
  for (const width of [120, 80, 41, 40, 39, 29, 28, 27, 9, 2, 0, 28, 40, 80]) {
    const lines = view.render(width);
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    assert.ok(
      lines.length <= (todoColumnLayout(width).hiddenLabels.length ? 11 : 10),
      "bounded preview plus hidden-column notice",
    );
    if (width >= 40) {
      const output = plain(view, width);
      assert.match(output, /3 rows omitted/);
      assert.match(output, /\/table-todo-detail/);
      assert.match(output, /Unique4/);
      assert.doesNotMatch(output, /Unique5/);
      assert.match(output, /Co\.\.\./);
    }
    if (width === 39) {
      assert.doesNotMatch(stripTerminalSequences(lines[1]), /Co\.\.\./);
      assert.match(plain(view, width), /Hidden: Completion · widen to show/);
    }
    if (width === 2) assert.equal(lines[1], "..", "core minimum-width fallback remains");
  }
  view.invalidate();
  assert.equal(JSON.stringify(details), before);
});

test("expanded preview reuses layouts and switches columns only at responsive breakpoints", () => {
  let tableThemeCalls = 0;
  const countingTheme = {
    fg: (token, text) => {
      if (token === "toolOutput") tableThemeCalls++;
      return text;
    },
  };
  const view = todoResultView(details, true, false, false, "c", countingTheme, "");
  for (const width of [80, 60, 41, 40, 39, 29, 28, 27, 12, 28, 40, 80, 120]) {
    const before = tableThemeCalls;
    const lines = view.render(width);
    assert.ok(tableThemeCalls > before, "a resized layout refreshes table styling");
    assert.ok(lines.every(line => visibleWidth(line) <= Math.min(100, width)));
    assert.match(lines[1], /Todo/);
    assert.equal(/\bID\b/.test(lines[1]), width >= 28);
    assert.equal(/Co\.\.\./.test(lines[1]), width >= 40);
    const after = tableThemeCalls;
    assert.deepEqual(view.render(width), lines);
    assert.equal(tableThemeCalls, after, "same-width rendering reuses table styling");
  }
  const capped = view.render(120);
  const after = tableThemeCalls;
  assert.deepEqual(view.render(110), capped);
  assert.equal(tableThemeCalls, after, "reading-width cap retains the same layout");
});

test("partial, failed, unavailable and empty states are honest; invalidation refreshes theme", () => {
  assert.match(plain(todoResultView(details, true, true, false, "c", theme, "")), /Updating/);
  assert.match(
    plain(todoResultView(details, true, true, false, "c", theme, "")),
    /after final result/,
  );
  assert.match(
    plain(todoResultView(undefined, true, false, true, "c", theme, "Execution failed")),
    /Failed.*counts unavailable/,
  );
  assert.match(
    plain(todoResultView(undefined, true, false, true, "c", theme, "Execution failed")),
    /Execution failed/,
  );
  assert.match(
    plain(
      todoResultView(
        { action: "list", todos: [], error: "Denied" },
        true,
        false,
        false,
        "c",
        theme,
        "",
      ),
    ),
    /Denied/,
  );
  assert.match(
    plain(todoResultView({ action: "list", todos: [] }, true, false, false, "c", theme, "")),
    /No todos/,
  );
  let color = "\x1b[31m";
  const activeTheme = { fg: (_token, text) => `${color}${text}\x1b[39m` };
  const view = todoResultView(details, true, false, false, "c", activeTheme, "");
  const before = view.render(80);
  assert.ok(before[1].includes("\x1b[31m"));
  color = "\x1b[32m";
  view.invalidate();
  const after = view.render(80);
  assert.ok(after.every(line => !line.includes("\x1b[31m")));
  assert.ok(after[1].includes("\x1b[32m"), "table header uses refreshed styling");
  assert.ok(after[2].includes("\x1b[32m"), "table row uses refreshed styling");
  assert.deepEqual(after.map(stripTerminalSequences), before.map(stripTerminalSequences));
});

test("registered renderer and detail command validate optional result errors", async () => {
  let resolve, command;
  extension({
    registerToolRenderer: fn => {
      resolve = fn;
    },
    registerCommand: (_name, definition) => {
      command = definition;
    },
  });
  const renderer = resolve("todo", () => undefined);
  const malformed = { action: "list", todos: [], error: 42 };
  const render = d =>
    plain(
      renderer.renderResult(
        { details: d, content: [{ type: "text", text: "Unstructured fallback" }] },
        { expanded: true, isPartial: false },
        theme,
        { args: { action: "list" }, isError: false, toolCallId: "c" },
      ),
    );
  const output = render(malformed);
  assert.match(output, /counts unavailable/);
  assert.match(output, /Unstructured fallback/);
  assert.doesNotMatch(output, /No todos/);

  let seen;
  const ctx = {
    hasUI: true,
    sessionManager: {
      getBranch: () => [
        {
          type: "message",
          message: { role: "toolResult", toolName: "todo", toolCallId: "c", details: malformed },
        },
      ],
    },
    ui: {
      editor: async (_title, prefill) => {
        seen = JSON.parse(prefill);
      },
      notify: () => {
        seen = "not found";
      },
    },
  };
  await command.handler("c", ctx);
  assert.equal(seen, "not found");
  for (const d of [details, { ...details, error: undefined }, { ...details, error: "Denied" }]) {
    assert.match(render(d), /8 todos · 3 done/);
    if (d.error) {
      assert.match(render(d), /Failed/);
      assert.match(render(d), /Denied/);
    } else assert.match(render(d), /Done/);
    ctx.sessionManager.getBranch = () => [
      {
        type: "message",
        message: { role: "toolResult", toolName: "todo", toolCallId: "c", details: d },
      },
    ];
    await command.handler("c", ctx);
    assert.deepEqual(seen, JSON.parse(JSON.stringify(d)));
  }
});

test("explicit renderer preserves other tools/actions; detail command retrieves all full values by tool-call ID within current branch", async () => {
  let resolve, command;
  extension({
    registerToolRenderer: fn => {
      resolve = fn;
    },
    registerCommand: (_name, definition) => {
      command = definition;
    },
  });
  const existing = { renderResult: () => ({ render: () => ["existing"], invalidate() {} }) };
  assert.equal(
    resolve("read", () => existing),
    existing,
  );
  const renderer = resolve("todo", () => existing);
  assert.equal(
    plain(
      renderer.renderResult({ details: { action: "add", todos }, content: [] }, {}, theme, {
        args: { action: "add" },
      }),
    ),
    "existing",
  );
  const entry = (id, d) => ({
    type: "message",
    message: { role: "toolResult", toolName: "todo", toolCallId: id, details: d },
  });
  let seen;
  const ctx = {
    hasUI: true,
    sessionManager: {
      getBranch: () => [entry("old", details), entry("new", { action: "list", todos: [] })],
    },
    ui: {
      editor: async (_title, prefill) => {
        seen = JSON.parse(prefill);
        return "discard me";
      },
      notify: () => {
        seen = "not found";
      },
    },
  };
  await command.handler("old", ctx);
  assert.deepEqual(seen, details);
  assert.equal(seen.todos[7].text, todos[7].text);
  await command.handler("", ctx);
  assert.deepEqual(seen.todos, []);
  await command.handler("missing", ctx);
  assert.equal(seen, "not found");
  await assert.rejects(command.handler("", { ...ctx, hasUI: false }), /non-UI consumers/);
});
