import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { stripTerminalSequences, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import { keyHint, keyText, initTheme } from "@earendil-works/pi-coding-agent";
import { assertHiddenNotice, assertLinesWithinWidth } from "./helpers/render-assertions.mjs";
import { installTestKeybindings } from "./helpers/select-fixtures.mjs";
initTheme("dark", false);
const bindings = {
  ...TUI_KEYBINDINGS,
  "app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
};
installTestKeybindings({ after }, bindings);
const {
  default: extension,
  todoResultView,
  previewLineLimit,
} = await createJiti(import.meta.url).import("../examples/tool-result.ts");
const theme = {
  fg: (_token, text) => text,
  style: (text, { bold }) => (bold ? `\x1b[1m${text}\x1b[22m` : text),
};
const todos = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  text: `Unique${i} full\nvalue ${"界".repeat(100)} end${i}`,
  done: i < 3,
}));
const details = { action: "list", todos };
const view = (d = details, expanded = false, partial = false, failed = false, fallback = "") =>
  todoResultView(d, expanded, partial, failed, theme, fallback, keyHint);
const plainLines = (component, width = 80) => component.render(width).map(stripTerminalSequences);
const plain = (component, width = 80) => plainLines(component, width).join("\n");

test("collapsed outcome and whole-row preview use Pi's exact remaining-todo hint", () => {
  const previewDetails = {
    action: "list",
    todos: todos.map(row => ({ ...row, text: `Unique${row.id} full\nvalue end${row.id}` })),
  };
  const before = JSON.stringify(previewDetails);
  for (const width of [80, 60]) {
    const collapsed = plainLines(view(previewDetails), width);
    const expanded = plainLines(view(previewDetails, true), width);
    // Two complete two-line todos fit; the unused fifth line cannot fit the next todo.
    const visibleTodos = Math.floor(previewLineLimit / 2);
    const limit = 2 + visibleTodos * 2; // summary and table header
    assert.equal(collapsed[0], "8 todos · 3 done · 5 open");
    assert.match(collapsed[1], /ID.*Todo.*State/);
    assert.deepEqual(collapsed.slice(0, limit), expanded.slice(0, limit));
    assert.equal(collapsed.length, limit + 1);
    assert.equal(
      collapsed.at(-1),
      `... (${previewDetails.todos.length - visibleTodos} more todos, ${stripTerminalSequences(keyHint("app.tools.expand", "to expand"))})`,
    );
    assertLinesWithinWidth(collapsed, width);
    assert.match(expanded.join("\n"), /Unique8/);
    assert.match(expanded.join("\n"), /end8/);
    assert.doesNotMatch(expanded.join("\n"), /more todos|omitted|shortened/);
  }
  assert.equal(JSON.stringify(previewDetails), before);
});

test("oversized todos stay whole and remaining-row counts refresh on resize", () => {
  const d = { action: "list", todos: [{ id: 1, text: "界".repeat(100), done: false }] };
  const collapsed = view(d);
  for (const width of [80, 20, 80]) {
    const lines = plainLines(collapsed, width);
    const expanded = plainLines(view(d, true), width);
    if (width === 20) {
      assert.equal(lines.length, 3); // summary, header, omission footer; no partial row
      assert.doesNotMatch(lines.join("\n"), /界/);
      assert.match(lines.at(-1), /^\.\.\. \(1 more todo\)/);
    } else {
      assert.deepEqual(lines, expanded);
      assert.doesNotMatch(lines.join("\n"), /more todos/);
    }
    assert.equal((expanded.join("").match(/界/g) ?? []).length, 100);
  }
  const expanded = plain(view(details, true));
  assert.match(expanded, /Unique7/);
  assert.match(expanded, /end7/);
  assert.equal((expanded.match(/界/g) ?? []).length, 800);
});

test("registered renderer uses host expansion hints independently of module bindings", () => {
  let resolve;
  extension({
    registerToolRenderer: fn => {
      resolve = fn;
    },
  });
  const renderer = resolve("todo", () => undefined);
  const render = key =>
    renderer.renderResult({ details, content: [] }, { expanded: false, isPartial: false }, theme, {
      args: { action: "list" },
      isError: false,
      keyText: action => {
        assert.equal(action, "app.tools.expand");
        return key;
      },
      keyHint: (_action, label) => `${key} ${label}`,
    });
  assert.match(plain(render("ctrl+e")), /ctrl\+e to expand/);
  assert.equal(plainLines(render("")).at(-1), "... (7 more todos)");
});

test("registered renderer updates its previous row component through toggles, results and themes", () => {
  let resolve;
  extension({
    registerToolRenderer: fn => {
      resolve = fn;
    },
  });
  const renderer = resolve("todo", () => undefined);
  const render = (result, expanded, lastComponent, activeTheme = theme) =>
    renderer.renderResult(result, { expanded, isPartial: false }, activeTheme, {
      args: { action: "list" },
      isError: false,
      keyText,
      keyHint,
      lastComponent,
    });
  const result = { details, content: [] };
  const first = render(result, false);
  const toggled = render(result, true, first);
  assert.equal(toggled, first);
  assert.equal(plain(toggled), plain(view(details, true)));
  assert.equal(plain(render(result, false, toggled)), plain(view(details)));
  const next = { details: { action: "list", todos: todos.slice(0, 1) }, content: [] };
  assert.equal(plain(render(next, true, toggled)), plain(view(next.details, true)));
  const colored = color => ({
    style: theme.style,
    fg: (_token, text) => `${color}${text}\x1b[39m`,
  });
  render(result, true, toggled, colored("\x1b[31m")).render(80);
  const restyled = render(result, true, toggled, colored("\x1b[32m")).render(80);
  assert.ok(
    restyled.every(line => !line.includes("\x1b[31m")),
    "cached cells take the new theme",
  );
  const foreign = { render: () => ["foreign"], invalidate() {} };
  assert.notEqual(render(result, false, foreign), foreign);
});

test("short and empty results have no false omission or shortening notices in either mode", () => {
  for (const expanded of [false, true]) {
    const small = view(
      { action: "list", todos: [{ id: 1, text: "Ship it", done: false }] },
      expanded,
    );
    for (const width of [80, 60, 200]) {
      const output = plain(small, width);
      assert.match(output, /Ship it Open/);
      assert.doesNotMatch(output, /more todos|omitted|shortened/);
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
  for (const [width, hidden] of [
    [13, []],
    [12, []],
    [11, ["State"]],
    [6, ["State"]],
    [5, ["ID", "State"]],
    [6, ["State"]],
    [12, []],
  ]) {
    const lines = plainLines(component, width);
    assert.equal(/ID/.test(lines[1]), !hidden.includes("ID"));
    assert.equal(/State/.test(lines[1]), !hidden.includes("State"));
    assertHiddenNotice(
      lines,
      width,
      hidden.length ? `Hidden: ${hidden.join(" · ")} · widen to show` : "",
    );
  }
});

test("resize, cache and invalidation preserve width bounds and refresh themed cells", () => {
  for (const expanded of [false, true]) {
    let color = "\x1b[31m",
      calls = 0;
    const activeTheme = {
      style: theme.style,
      fg: (_token, text) => {
        calls++;
        return `${color}${text}\x1b[39m`;
      },
    };
    const component = todoResultView(details, expanded, false, false, activeTheme, "", keyHint);
    for (const width of [120, 80, 60, 40, 39, 28, 27, 9, 2, 0, 28, 40, 80]) {
      const lines = component.render(width);
      assertLinesWithinWidth(lines, Math.min(100, width));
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
    assert.ok(after[1].includes("\x1b[1m"), "table headers remain bold");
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
      keyHint,
    );
    assert.match(plain(unavailable), /Failed.*counts unavailable/);
    assert.match(plain(unavailable), /Execution failed *\nTry again/);
    assert.match(plain(view({ action: "list", todos: [], error: "Denied" }, expanded)), /Denied/);
  }
  const fallback = "failure\n".repeat(10) + "last detail";
  const collapsed = todoResultView(undefined, false, false, true, theme, fallback, keyHint);
  const expanded = todoResultView(undefined, true, false, true, theme, fallback, keyHint);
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
        { args: { action }, isError: false, toolCallId: "c", keyHint, keyText },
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
