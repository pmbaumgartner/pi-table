import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import {
  stripTerminalSequences,
  visibleWidth,
  truncateToWidth,
  KeybindingsManager,
  setKeybindings,
} from "@earendil-works/pi-tui";
import { keyHint, initTheme } from "@earendil-works/pi-coding-agent";
initTheme("dark", false);
const bindings = {
  "app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
};
setKeybindings(new KeybindingsManager(bindings));
const {
  default: extension,
  todoResultView,
  todoColumnLayout,
  previewLineLimit,
} = await createJiti(import.meta.url).import("../examples/tool-result.ts");
const theme = { fg: (_token, text) => text };
const todos = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  text: `Unique${i} full\nvalue ${"界".repeat(100)} end${i}`,
  done: i < 3,
}));
const details = { action: "list", todos };
const view = (d = details, expanded = false, partial = false, failed = false, fallback = "") =>
  todoResultView(d, expanded, partial, failed, theme, fallback);
const plainLines = (component, width = 80) => component.render(width).map(stripTerminalSequences);
const plain = (component, width = 80) => plainLines(component, width).join("\n");

test("collapsed outcome and capped wrapped preview use Pi's exact remaining-line hint", () => {
  const before = JSON.stringify(details);
  for (const width of [80, 60]) {
    const collapsed = plainLines(view(), width);
    const expanded = plainLines(view(details, true), width);
    const limit = 2 + previewLineLimit; // summary and table header
    assert.match(collapsed[0], /Todos list: Done · 8 todos · 3 done/);
    assert.match(collapsed[1], /ID.*Todo.*State/);
    assert.deepEqual(collapsed.slice(0, limit), expanded.slice(0, limit));
    assert.equal(collapsed.length, limit + 1);
    assert.equal(
      collapsed.at(-1),
      `... (${expanded.length - limit} more lines, ${stripTerminalSequences(keyHint("app.tools.expand", "to expand"))})`,
    );
    assert.ok(collapsed.every(line => visibleWidth(line) <= width));
    assert.match(expanded.join("\n"), /Unique7/);
    assert.match(expanded.join("\n"), /end7/);
    assert.equal((expanded.join("").match(/界/g) ?? []).length, 800);
    assert.doesNotMatch(expanded.join("\n"), /more lines|omitted|shortened/);
  }
  assert.equal(JSON.stringify(details), before);
});

test("expand hint follows the configured host binding", () => {
  setKeybindings(new KeybindingsManager(bindings, { "app.tools.expand": "ctrl+e" }));
  try {
    assert.match(plain(view()), /ctrl\+e to expand/);
  } finally {
    setKeybindings(new KeybindingsManager(bindings));
  }
});

test("short and empty results have no false omission or shortening notices in either mode", () => {
  for (const expanded of [false, true]) {
    const small = view(
      { action: "list", todos: [{ id: 1, text: "Ship it", done: false }] },
      expanded,
    );
    for (const width of [80, 60]) {
      const output = plain(small, width);
      assert.match(output, /Ship it.*Open/);
      assert.doesNotMatch(output, /more lines|omitted|shortened/);
      assert.equal(small.render(width).length, 3);
    }
    assert.match(plain(view({ action: "list", todos: [] }, expanded)), /No todos/);
  }
});

test("expanded values retain explicit newlines, spacing, long IDs and all rows", () => {
  const component = view(
    { action: "list", todos: [{ id: 123456, text: "First  part\nSecond part", done: true }] },
    true,
  );
  for (const width of [80, 60]) {
    const lines = plainLines(component, width);
    assert.match(lines[2], /1234.*First {2}part.*Done/);
    assert.match(lines[3], /56.*Second part/);
    assert.equal(lines.length, 4);
  }
});

test("collapsed responsive columns disclose hidden fields and restore on growth", () => {
  const component = view({
    action: "list",
    todos: [{ id: 42, text: "Review staging deployment", done: true }],
  });
  const full = todoColumnLayout(60);
  for (const [width, hidden] of [
    [40, []],
    [39, ["State"]],
    [28, ["State"]],
    [27, ["ID", "State"]],
    [28, ["State"]],
    [40, []],
  ]) {
    const layout = todoColumnLayout(width);
    assert.deepEqual(layout.hiddenLabels, hidden);
    assert.deepEqual(
      full.columns.filter(column => !layout.columns.includes(column)).map(column => column.header),
      hidden,
    );
    const lines = plainLines(component, width);
    assert.equal(/ID/.test(lines[1]), !hidden.includes("ID"));
    assert.equal(/State/.test(lines[1]), !hidden.includes("State"));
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
});

test("resize, cache and invalidation preserve width bounds and refresh themed cells", () => {
  for (const expanded of [false, true]) {
    let color = "\x1b[31m",
      calls = 0;
    const activeTheme = {
      fg: (_token, text) => {
        calls++;
        return `${color}${text}\x1b[39m`;
      },
    };
    const component = todoResultView(details, expanded, false, false, activeTheme, "");
    for (const width of [120, 80, 60, 40, 39, 28, 27, 9, 2, 0, 28, 40, 80]) {
      const lines = component.render(width);
      assert.ok(lines.every(line => visibleWidth(line) <= Math.min(100, width)));
      const before = calls;
      assert.deepEqual(component.render(width), lines);
      // Summary and (when present) footer are restyled, but cached table cells are not.
      assert.ok(calls - before <= 3);
    }
    const before = component.render(80);
    color = "\x1b[32m";
    component.invalidate();
    const after = component.render(80);
    assert.ok(after.every(line => !line.includes("\x1b[31m")));
    assert.ok(after[1].includes("\x1b[32m"));
    assert.ok(after[2].includes("\x1b[32m"));
    assert.deepEqual(after.map(stripTerminalSequences), before.map(stripTerminalSequences));
  }
});

test("partial and failed results keep honest states and show failure text in both modes", () => {
  for (const expanded of [false, true]) {
    assert.match(plain(view(details, expanded, true)), /Updating/);
    const unavailable = todoResultView(
      undefined,
      expanded,
      false,
      true,
      theme,
      "Execution failed\nTry again",
    );
    assert.match(plain(unavailable), /Failed.*counts unavailable/);
    assert.match(plain(unavailable), /Execution failed *\nTry again/);
    assert.match(plain(view({ action: "list", todos: [], error: "Denied" }, expanded)), /Denied/);
  }
  const fallback = "failure\n".repeat(10) + "last detail";
  const collapsed = todoResultView(undefined, false, false, true, theme, fallback);
  const expanded = todoResultView(undefined, true, false, true, theme, fallback);
  assert.match(plain(collapsed), /6 more lines/);
  assert.match(plain(expanded), /last detail/);
});

test("registered renderer validates details and delegates other tools and actions", () => {
  let resolve;
  extension({
    registerToolRenderer: fn => {
      resolve = fn;
    },
  });
  const existing = { renderResult: () => ({ render: () => ["existing"], invalidate() {} }) };
  assert.equal(
    resolve("read", () => existing),
    existing,
  );
  const renderer = resolve("todo", () => existing);
  const render = (d, action = "list") =>
    plain(
      renderer.renderResult(
        { details: d, content: [{ type: "text", text: "Unstructured fallback" }] },
        { expanded: true, isPartial: false },
        theme,
        { args: { action }, isError: false, toolCallId: "c" },
      ),
    );
  assert.equal(render({ action: "add", todos }, "add"), "existing");
  const output = render({ action: "list", todos: [], error: 42 });
  assert.match(output, /counts unavailable/);
  assert.match(output, /Unstructured fallback/);
  assert.doesNotMatch(output, /No todos/);
  for (const d of [details, { ...details, error: undefined }, { ...details, error: "Denied" }]) {
    const output = render(d);
    assert.match(output, /8 todos · 3 done/);
    assert.match(output, /Unique7/);
    if (d.error) {
      assert.match(output, /Failed/);
      assert.match(output, /Denied/);
    } else assert.match(output, /Done/);
  }
});
