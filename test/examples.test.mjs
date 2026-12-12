import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import {
  CURSOR_MARKER,
  KeybindingsManager,
  TUI_KEYBINDINGS,
  TuiAltScreen,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { Table } from "../dist/index.js";
import { assertLinesWithinWidth } from "./helpers/render-assertions.mjs";

const jiti = createJiti(import.meta.url, {
  alias: { "@pmbaumgartner/pi-table": new URL("../dist/index.js", import.meta.url).pathname },
});
const { default: packedExample } = await jiti.import(
  "../examples/packed-consumer/updating-table.ts",
);
const { default: widgetExample, pipelineView } = await jiti.import("../examples/widget.ts");
const { default: screenExample, createJobBrowser } = await jiti.import(
  "../examples/custom-screen.ts",
);
const { jobColumns, jobTheme, sampleJobs } = await jiti.import("../examples/jobs.ts");
const plainTheme = { style: text => text, fg: (_color, text) => text };
const plain = lines => lines.map(stripTerminalSequences);
const text = component => plain(component.render(80)).join("\n");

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

test("job columns hide lowest priority first, keep the job name, and restore on growth", () => {
  const table = new Table({ columns: jobColumns(), rows: sampleJobs(), padding: 2 });
  const wide = table.render(120);
  assert.deepEqual(table.measure(120).hiddenColumns, []);
  const order = [];
  for (let width = 119; width >= 24; width--) {
    const hidden = table.measure(width).hiddenColumns.map(column => column.label);
    for (const label of order)
      assert.ok(hidden.includes(label), `${label} stays hidden at ${width}`);
    order.push(...hidden.filter(label => !order.includes(label)));
    const lines = table.render(width);
    assertLinesWithinWidth(lines, width);
    assert.match(plain(lines).join("\n"), /test +· /);
  }
  assert.deepEqual(order, ["Trend", "Started", "Branch", "Duration", "Run", "Status"]);
  assert.deepEqual(table.render(120), wide);
});

test("job trends use each row's own range and leave space between sparklines", () => {
  const column = jobColumns().find(column => column.id === "trend");
  const jobs = sampleJobs();
  for (const job of jobs) assert.match(column.value(job), /^[▁▂▃▄▅▆]{8}$/);
  const trend = history => column.value({ ...jobs[0], history });
  assert.equal(trend([10, 20, 60, 40]), "▁▂▆▄");
  assert.equal(trend([1, 2, 6, 4]), "▁▂▆▄");
  assert.equal(trend([20, 20, 20]), "▁▁▁");
  assert.equal(trend([]), "");
});

test("search highlights matching spans in every searchable column without moving layout", () => {
  const underline = {
    style: (value, { bg }) => (bg === "searchMatchBg" ? `\x1b[4m${value}\x1b[24m` : value),
    fg: (_color, value) => value,
  };
  const render = query =>
    new Table({
      columns: jobColumns({ query }),
      rows: sampleJobs(),
      padding: 2,
      theme: jobTheme(() => underline),
    }).render(100);
  const unhighlighted = plain(render(""));
  for (const [query, match] of [
    ["unit", "unit"],
    ["main", "main"],
    ["4841", "4841"],
    ["TEST", "test"],
  ]) {
    const lines = render(query);
    assert.deepEqual(plain(lines), unhighlighted, query);
    assert.ok(
      lines.some(line => line.includes(`\x1b[4m${match}\x1b[24m`)),
      query,
    );
  }
});

test("pipeline widget fills its width, advances live rows and caps reading width", () => {
  const view = pipelineView(() => plainTheme);
  let lines = plain(view.component.render(100));
  assert.match(lines[0], /^Pipeline #4845 · feat\/search {2,}0\/6 passed · 0s$/);
  assert.match(lines[1], /^Job +Status +Progress +Duration$/);
  for (const line of lines.slice(0, 2)) assert.equal(visibleWidth(line), 100);
  assert.match(lines[2], /^build +· compile \(Node 24\) +• running +─+ +0s$/);
  assert.equal(view.component.render(80).length, 8, "no job wraps at 80 columns");
  for (let tick = 0; tick < 14; tick++) view.advance();
  lines = plain(view.component.render(100));
  assert.match(lines[0], /5\/6 passed · 3m 02s$/);
  assert.ok(lines.some(line => /^deploy · preview environment +• running/.test(line)));
  assert.equal(lines.filter(line => /✓ passed/.test(line)).length, 5);
  const capped = view.component.render(200);
  assertLinesWithinWidth(capped, 120);
  assert.equal(visibleWidth(capped[0]), 120);
  const narrow = plain(view.component.render(50));
  assertLinesWithinWidth(narrow, 50);
  assert.match(narrow[0], /5\/6 passed/);
  assert.equal(narrow.length, 2);
  assert.match(narrow[1], /preview environment +• running/);
});

test("short widgets prioritize unfinished jobs and restore full rows after resizing", () => {
  const terminal = { rows: 12 };
  const view = pipelineView(() => plainTheme, terminal);
  const render = width => plain(view.component.render(width));
  for (let tick = 0; tick < 6; tick++) view.advance();
  for (const width of [24, 40, 60, 80]) {
    const lines = render(width);
    assertLinesWithinWidth(lines, width);
    assert.equal(lines.length, 4);
    assert.match(lines[0], width === 24 ? /#4845 +2\/6 passed \+1/ : /2\/6 passed · 1 more/);
    for (const job of lines.slice(1)) assert.match(job, /• running/);
    if (width >= 40) assert.match(lines[1], /━+─+/);
  }
  terminal.rows = 24;
  const full = render(80);
  assert.equal(full.length, 8);
  assert.match(full.at(-1), /preview environment +· queued/);
  terminal.rows = 10;
  assert.equal(render(80).length, 2);
  for (let tick = 6; tick < 18; tick++) view.advance();
  const complete = render(60);
  assert.equal(complete.length, 1);
  assert.match(complete[0], /6\/6 passed/);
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
  const compile = /compile \(Node 24\) +• running +━*─+ +(\d+)s/;
  await show("", ctx);
  assert.equal(compile.exec(text(component))?.[1], "0");
  t.mock.timers.tick(1000);
  assert.equal(compile.exec(text(component))?.[1], "13");
  assert.equal(renders, 1);
  await show("", ctx);
  t.mock.timers.tick(1000);
  assert.equal(renders, 2, "replacement leaves only one timer");
  assert.equal(compile.exec(text(component))?.[1], "13");
  // Theme invalidation must reach the cached table through the widget.
  ui.theme = { style: value => `\x1b[31m${value}`, fg: (_color, value) => value };
  component.invalidate();
  assert.ok(component.render(80).some(line => line.includes("\x1b[31m")));
  ui.theme = { style: value => `\x1b[34m${value}`, fg: (_color, value) => value };
  component.invalidate();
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

function browserFixture(
  rows = sampleJobs(),
  terminal = { rows: 24 },
  keys = new KeybindingsManager(TUI_KEYBINDINGS),
) {
  initTheme("dark", false); // getSelectListTheme() reads Pi's active theme.
  const results = [];
  let redraws = 0;
  const browser = createJobBrowser(
    { requestRender: () => redraws++, terminal },
    () => plainTheme,
    keys,
    job => results.push(job),
    rows,
  );
  const output = (width = 90) => plain(browser.render(width)).join("\n");
  return { browser, results, output, redraws: () => redraws };
}

/** Frame content without the border and its two cells of horizontal padding. */
const inside = output =>
  output
    .split("\n")
    .slice(1, -1)
    .map(line => line.slice(3, -3));
const hintLine = output => inside(output).at(-2).trim();
const runs = output =>
  inside(output)
    .map(line => /^[→ ] (\d{4}) /.exec(line)?.[1])
    .filter(Boolean);
const ids = jobs => jobs.map(job => String(job.id));

test("browser fills a framed panel with counts, views and state-aware hints", () => {
  const terminal = { rows: 24 };
  const { browser, output, results } = browserFixture(sampleJobs(), terminal);
  for (const rows of [24, 16, 24]) {
    terminal.rows = rows;
    for (const width of [90, 60]) {
      const lines = output(width).split("\n");
      assert.equal(lines.length, rows - 2, "the panel fills the overlay height");
      assertLinesWithinWidth(lines, width);
      assert.match(lines[0], /^╭─+╮$/);
      assert.match(lines.at(-1), /^╰─+╯$/);
      const padY = rows >= 18 ? 1 : 0;
      const content = inside(lines.join("\n")).slice(padY, lines.length - 2 - padY);
      assert.match(content[0], /^CI jobs · pi-table +24 jobs · 3 running · 3 failed$/);
      assert.match(content[1], /^\[All\] {2}Active {2}Failed {4}Search: /);
      assert.equal(content[2].trim(), "");
      assert.match(content[3], /^ {2}# ↓ +Job/);
      assert.equal(content.at(-2).trim(), "");
      const hints = content.at(-1).trimEnd();
      assert.match(
        hints,
        /^↑↓ move {2}enter select {2}tab view {2}(ctrl\+s sort {2})?escape\/ctrl\+c close/,
      );
      assert.equal(hints.includes("ctrl+s sort"), width === 90);
      assert.equal(
        content.includes("Hidden: Branch · Trend · Started · widen to show".padEnd(width - 6)),
        width === 60,
      );
    }
  }
  terminal.rows = 10;
  assert.match(output(), /CI jobs · enlarge terminal/);
  browser.handleInput("\r"); // No invisible confirmation in the recovery view.
  assert.deepEqual(results, []);
  browser.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("a browser opened in a four-line terminal can be dismissed", () => {
  const { browser, output, results } = browserFixture(sampleJobs(), { rows: 4 });
  assert.match(output(), /escape\/ctrl\+c close/);
  browser.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("narrow panels retain run IDs and the search cursor or pause for resize", () => {
  const { browser, output, results } = browserFixture();
  browser.handleInput("unit");
  for (const width of [36, 32, 25]) {
    const lines = browser.render(width);
    assertLinesWithinWidth(lines, width);
    assert.ok(lines.some(line => line.includes(CURSOR_MARKER)));
    assert.match(plain(lines).join("\n"), /→ 4841 +unit \(Node 24\)/);
  }
  assert.match(output(21), /close/);
  browser.handleInput("\x1b[B");
  browser.handleInput("\r");
  assert.deepEqual(results, []);
  assert.match(output(36), /→ 4841 +unit \(Node 24\)/);
});

test("printable selection keys stay available to search, including Kitty input", () => {
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.down": ["down", "j"],
    "tui.select.up": ["up", "k"],
    "tui.select.confirm": ["enter", "shift+j", "space"],
  });
  const { browser, output, results } = browserFixture(sampleJobs(), { rows: 24 }, keys);
  assert.match(hintLine(output()), /↑↓ move {2}enter select/);
  for (const data of ["1", "0", "\x1b[107u"]) browser.handleInput(data);
  assert.match(output(), /Search: 10k +1\/24/);
  browser.handleInput("\x1b");
  for (const data of ["j", " ", "J"]) browser.handleInput(data);
  assert.match(output(), /Search: j J/);
  assert.deepEqual(results, []);
});

test("browser follows injected keys and drops hints for conflicting bindings", () => {
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.down": "ctrl+s",
    "tui.select.pageDown": "tab",
    "tui.select.confirm": "ctrl+y",
    "tui.select.cancel": ["ctrl+x", "ctrl+c"],
  });
  const { browser, output, results } = browserFixture(sampleJobs(), { rows: 24 }, keys);
  assert.match(output(), /ctrl\+y select/);
  assert.match(output(), /ctrl\+x\/ctrl\+c close/);
  assert.doesNotMatch(output(), /ctrl\+s sort|tab view/);
  browser.handleInput("\x13"); // Moves down instead of sorting.
  browser.handleInput("\t"); // Pages down instead of switching views.
  assert.match(output(), /# ↓/);
  assert.doesNotMatch(output(), /Search: .*\d\/24/, "the view is still All");
  browser.handleInput("\x19");
  assert.deepEqual(results, [sampleJobs()[13]]);
});

test("a printable cancel binding still dismisses an empty browser", () => {
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, { "tui.select.cancel": "q" });
  const { browser, output, results } = browserFixture([], { rows: 24 }, keys);
  assert.match(hintLine(output()), /q close/);
  browser.handleInput("q");
  assert.deepEqual(results, [undefined]);
});

test("browser omits hints for unbound actions and singleton navigation", () => {
  const keys = new KeybindingsManager(TUI_KEYBINDINGS, {
    "tui.select.confirm": [],
    "tui.select.cancel": [],
  });
  const { output } = browserFixture(sampleJobs().slice(0, 1), { rows: 24 }, keys);
  assert.equal(hintLine(output()), "tab view");
});

test("browser keeps the selected run through sorting, refresh and resizing", () => {
  const jobs = sampleJobs();
  const { browser, results, output, redraws } = browserFixture(jobs);
  browser.handleInput("\x1b[B");
  browser.handleInput("\x13");
  assert.match(output(), /Time ↓/);
  assert.doesNotMatch(output(), /# ↓/);
  assert.match(output(), /→ 4843 /);
  const refreshed = jobs.map(job => ({ ...job, seconds: job.seconds + 1 }));
  browser.updateRows(refreshed);
  for (const width of [90, 60, 90]) {
    const lines = browser.render(width);
    assertLinesWithinWidth(lines, width);
    assert.match(plain(lines).join("\n"), /→ 4843 /);
  }
  browser.handleInput("\r");
  assert.deepEqual(results, [refreshed[1]]);
  assert.ok(redraws() >= 3);
});

test("browser searches runs, edits the query, and clears before closing", () => {
  const { browser, output, results } = browserFixture();
  const height = output().split("\n").length;
  browser.handleInput("unit");
  assert.match(output(), /Search: unit +4\/24/);
  assert.deepEqual(runs(output()), ["4841", "4838", "4831", "4827"]);
  browser.handleInput("\x7f");
  browser.handleInput("\x7f");
  browser.handleInput("\x7f");
  browser.handleInput("\x7f");
  browser.handleInput("4841");
  assert.deepEqual(runs(output()), ["4841"]);
  browser.handleInput("zzzz");
  assert.match(output(), /No matching rows/);
  assert.doesNotMatch(output(), /enter select/);
  assert.equal(output().split("\n").length, height, "empty results keep the panel height");
  assert.match(hintLine(output()), /escape clear$/);
  browser.handleInput("\x1b"); // Clear, do not close.
  assert.deepEqual(results, []);
  assert.equal(runs(output()).length, 12);
  browser.handleInput("main");
  assert.equal(runs(output()).length, 7);
  browser.handleInput("\x1b");
  browser.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("browser views combine with search", () => {
  const jobs = sampleJobs();
  const { browser, output } = browserFixture(jobs);
  browser.handleInput("\t");
  assert.match(output(), /\[Active\].* 4\/24/);
  assert.deepEqual(
    runs(output()),
    ids(jobs.filter(job => job.status === "running" || job.status === "queued")),
  );
  browser.handleInput("\t");
  assert.deepEqual(runs(output()), ids(jobs.filter(job => job.status === "failed")));
  browser.handleInput("unit");
  assert.deepEqual(runs(output()), ["4841"]);
  browser.handleInput("\x1b[Z");
  assert.match(output(), /No matching rows/);
  browser.handleInput("\t");
  browser.handleInput("\t");
  assert.deepEqual(runs(output()), ["4841", "4838", "4831", "4827"]);
});

test("browser delegates focus and closes only once on cancellation or disposal", () => {
  const { browser, results, output } = browserFixture();
  assert.equal(browser.capturesViewportInput, true);
  browser.focused = false;
  assert.doesNotMatch(hintLine(output()), /move|select|close/, "unfocused means no key hints");
  browser.handleInput("\x1b[B");
  browser.handleInput("\r");
  assert.deepEqual(results, []);
  browser.focused = true;
  browser.handleInput("\r");
  browser.handleInput("\x1b");
  assert.deepEqual(results, [sampleJobs()[0]]);

  const canceled = browserFixture();
  canceled.browser.handleInput("\x1b");
  canceled.browser.handleInput("\r");
  assert.deepEqual(canceled.results, [undefined]);
  const disposed = browserFixture();
  disposed.browser.dispose();
  disposed.browser.handleInput("\r");
  disposed.browser.updateRows([]);
  assert.deepEqual(disposed.results, []);
});

test("browser command reports the chosen job and reopens fresh", async () => {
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
  component.render(90);
  component.handleInput("\r");
  component.handleInput("\r");
  await first;
  assert.deepEqual(notifications, ["Selected #4843 build · docs site"]);
  const second = open("", ctx);
  component.handleInput("\x1b");
  component.handleInput("\r");
  await second;
  assert.equal(completions, 2);
  assert.deepEqual(notifications, ["Selected #4843 build · docs site"]);
});

function browserMouse(type, x, y, extra = {}) {
  return {
    type,
    button: "left",
    x,
    y,
    screenX: x + 7,
    screenY: y + 3,
    width: 90,
    height: 22,
    shift: false,
    alt: false,
    ctrl: false,
    ...extra,
  };
}
const rowY = (lines, run) => lines.findIndex(line => line.includes(` ${run} `));

test("browser routes offset row clicks without repaint and forwards host focus", () => {
  const { browser, results } = browserFixture();
  browser.focused = false;
  const lines = plain(browser.render(90));
  assert.ok(!lines.some(line => line.includes(CURSOR_MARKER)));
  const y = rowY(lines, 4842);
  assert.ok(y > 5);
  assert.deepEqual(browser.handleMouse(browserMouse("press", 4, y)), {
    handled: true,
    focus: true,
  });
  browser.focused = true; // Pi focuses the delegating wrapper from the result.
  assert.ok(browser.render(90).some(line => line.includes(CURSOR_MARKER)));
  // A second target exercises press/click without any intervening render.
  const nextY = rowY(lines, 4841);
  browser.handleMouse(browserMouse("press", 4, nextY));
  assert.equal(browser.handleMouse(browserMouse("click", 4, nextY)).handled, true);
  assert.deepEqual(results, [sampleJobs()[3]]);
  assert.equal(browser.handleMouse(browserMouse("press", 4, y)), undefined);
});

test("browser routes wheel results and ignores framing and outside hits", () => {
  const { browser, output, results } = browserFixture();
  const lines = output().split("\n");
  const y = rowY(lines, 4843);
  for (const [x, row] of [
    [0, y],
    [2, y],
    [87, y],
    [4, 0],
    [4, 2],
    [4, 4],
    [4, lines.length - 1],
  ]) {
    assert.equal(browser.handleMouse(browserMouse("press", x, row)), undefined, `${x},${row}`);
  }
  const result = browser.handleMouse(
    browserMouse("wheel", 4, y, { button: "none", wheelDelta: 1 }),
  );
  assert.equal(result.handled, true);
  assert.notEqual(result.render, false);
  assert.match(output(), /→ 4843 /);
  browser.handleInput("\r");
  assert.deepEqual(results, [sampleJobs()[1]]);
});

test("browser clears mouse routing in recovery, zero width and disposal", () => {
  const terminal = { rows: 24 };
  const { browser, output, results } = browserFixture(sampleJobs(), terminal);
  const y = rowY(output().split("\n"), 4843);
  const press = () => browser.handleMouse(browserMouse("press", 4, y));
  terminal.rows = 10;
  assert.equal(press(), undefined, "current terminal height blocks stale routing before render");
  output();
  terminal.rows = 24;
  assert.equal(press(), undefined);
  output();
  assert.equal(press().handled, true);
  browser.render(0);
  assert.equal(press(), undefined);
  output();
  browser.dispose();
  assert.equal(press(), undefined);
  browser.render(90);
  assert.equal(press(), undefined);
  assert.deepEqual(results, []);
});

function fullscreen(t, columns = 80) {
  initTheme("dark", false);
  let input;
  const terminal = {
    columns,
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
  return { terminal, tui, input: data => input(data), screen: () => plain(tui.getScreenLines()) };
}

test("resizing an open overlay restores columns and keeps search and selection visible", async t => {
  const { terminal, tui, input, screen } = fullscreen(t, 40);
  const open = registration(screenExample).commands.get("table-screen");
  const notifications = [];
  tui.start();
  const pending = open("", {
    mode: "tui",
    ui: {
      theme: plainTheme,
      notify: message => notifications.push(message),
      custom: (factory, { overlayOptions }) =>
        new Promise(resolve => {
          const browser = factory(
            tui,
            plainTheme,
            new KeybindingsManager(TUI_KEYBINDINGS),
            resolve,
          );
          // Pi resolves options once when mounting the overlay.
          tui.showOverlay(
            browser,
            typeof overlayOptions === "function" ? overlayOptions() : overlayOptions,
          );
        }),
    },
  });
  tui.renderNow();
  input("unit");
  input("\x1b[B");
  for (const columns of [40, 60, 80, 120, 40, 180]) {
    terminal.columns = columns;
    tui.renderNow();
    const lines = screen();
    assertLinesWithinWidth(lines, columns);
    const text = lines.join("\n");
    assert.match(text, /Search: unit/);
    assert.match(text, /→ 4838 +(?:test +· )?unit \(Node 25\).*✓ passed/);
    if (columns === 40) assert.match(text, /4 columns hidden/);
    if (columns >= 120) assert.match(text, /Job +Branch +Status +Trend +Time +Started/);
  }
  const row = rowY(screen(), 4841);
  const click = x => {
    input(`\x1b[<0;${x + 1};${row + 1}M`);
    input(`\x1b[<0;${x + 1};${row + 1}m`);
  };
  click(15); // Inside the wide overlay but left of the centered panel.
  tui.renderNow();
  assert.match(screen().join("\n"), /→ 4838 /);
  click(screen()[row].indexOf("4841"));
  await pending;
  assert.deepEqual(notifications, ["Selected #4841 test · unit (Node 24)"]);
});

test("fullscreen dispatch reaches the framed browser for wheel, focus and same-frame clicks", t => {
  const { tui, input, screen } = fullscreen(t);
  const chosen = [];
  const jobs = sampleJobs();
  const browser = createJobBrowser(
    tui,
    () => plainTheme,
    new KeybindingsManager(TUI_KEYBINDINGS),
    job => chosen.push(job),
    jobs,
  );
  browser.focused = false;
  const render = browser.render;
  let renders = 0;
  browser.render = width => {
    renders++;
    return render(width);
  };
  tui.setLayoutRoot(browser);
  tui.start();
  tui.renderNow();
  const wheelY = rowY(screen(), 4844);
  input(`\x1b[<65;5;${wheelY + 1}M`);
  tui.renderNow();
  assert.ok(screen().some(line => /• 4843 /.test(line)));
  const clickY = rowY(screen(), 4841);
  assert.ok(clickY > 0);
  const painted = renders;
  input(`\x1b[<0;5;${clickY + 1}M`);
  assert.equal(browser.focused, true, "the host applies focus to the wrapper and its children");
  assert.deepEqual(chosen, []);
  input(`\x1b[<0;5;${clickY + 1}m`);
  assert.equal(renders, painted, "press/release/click run before the scheduled repaint");
  assert.deepEqual(chosen, [jobs[3]]);
});
