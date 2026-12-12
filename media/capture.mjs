import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { sliceByColumn, stripTerminalSequences } from "@earendil-works/pi-tui";
import { formatDuration, pipelineElapsed, pipelineLength } from "../examples/jobs.ts";
import { animation, still } from "./render.mjs";
import { withPi } from "./rex.mjs";

// Crop to the actual overlay. Pi's editor and footer remain visible around it in Rex.
function panel(lines) {
  const plain = lines.map(stripTerminalSequences);
  const top = plain.findIndex(line => line.includes("╭"));
  const bottom = plain.findIndex(line => line.includes("╰"));
  assert.ok(top >= 0 && bottom > top);
  const left = plain[top].indexOf("╭");
  const width = plain[top].indexOf("╮") - left + 1;
  assert.equal(plain[bottom][left + width - 1], "╯");
  return lines.slice(top, bottom + 1).map(line => sliceByColumn(line, left, width));
}

const browser = [];
let responsive;
await withPi(["examples/custom-screen.ts"], null, async ({ resize, wait, command, key }) => {
  // Start narrow to catch overlays stuck at their initial width.
  resize(70, 20);
  await wait(/~\/pi-table/, /demo/);
  await command("/table-screen");
  await wait(/Hidden: Branch · Trend · Started/, /→ 4844/);
  resize(106, 21);
  async function frame(delay, ...patterns) {
    browser.push([panel(await wait(/Trend/, /Started/, ...patterns)), delay]);
  }
  await frame(1600, /→ 4844/, /4841 .*failed/);
  for (const query of ["t", "te", "tes", "test"]) {
    key(query.at(-1));
    await frame(query === "test" ? 1000 : 160, new RegExp(`Search: ${query} `));
  }
  key("down");
  await frame(850, /→ 4841/, /9\/24/);
  key("ctrl+s");
  await frame(2200, /Time ↓/, /4837 .*passed[\s\S]*→ 4841 .*failed/);

  // Keep the same selection through a live resize in both directions.
  resize(70, 20);
  await wait(/Hidden: Branch · Trend · Started/, /Time ↓/, /→ 4841/);
  resize(106, 21);
  await wait(/Branch +Status +Trend/, /Time ↓/, /→ 4841/);
  key("ctrl+s");
  await frame(900, /# ↓/, /→ 4841/);
  key("up");
  await frame(450, /→ 4844/);
  key("escape");
  await wait(/job, branch or #/, /→ 4844/);

  // A narrow split keeps the query, run numbers and status visible together.
  resize(40, 17);
  await wait(/4 columns hidden/, /→ 4844/);
  for (const letter of "unit") key(letter);
  await wait(/Search: unit/, /4\/24/, /→ 4841/);
  key("down");
  responsive = panel(await wait(/→ 4838 .*passed/, /4841 .*failed/, /4827/));
  key("escape");
  await wait(/job, branch or #/);
  key("escape");
  await wait(/~\/pi-table/);
});

let result;
await withPi(
  [
    "node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts",
    "examples/tool-result.ts",
  ],
  "release.jsonl",
  async ({ resize, wait, key }) => {
    resize(76, 28);
    const lines = await wait(/3 more todos/, /ctrl\+o to expand/, /Fix that before deploying/);
    const first = lines.findIndex(line => line.includes("Can we deploy"));
    const last = lines.findIndex(line => line.includes("Fix that before deploying"));
    assert.ok(first > 0 && last > first);
    result = lines.slice(first - 1, last + 1);
    key("ctrl+o");
    await wait(/Share the preview URL/);
    key("ctrl+o");
    await wait(/3 more todos/);
  },
);

const widget = [];
await withPi(["examples/widget.ts"], null, async ({ resize, wait, command, send }) => {
  resize(88, 20);
  await wait(/~\/pi-table/, /demo/);
  await command("/table-demo");
  await wait(/Pipeline #4845/, /Progress/);
  send("Show me the preview URL when the checks pass.");
  for (let tick = 0; tick < pipelineLength; tick++) {
    const elapsed = formatDuration(pipelineElapsed(tick));
    const lines = await wait(/Show me the preview/, new RegExp(`passed · ${elapsed} *$`, "m"));
    const first = lines.findIndex(line => line.includes("Pipeline #4845"));
    const editor = lines.findIndex(line => line.includes("Show me the preview"));
    assert.ok(first >= 0 && editor > first);
    const complete = stripTerminalSequences(lines[first]).includes("6/6 passed");
    widget.push([lines.slice(first, editor + 2), complete ? 1800 : 320]);
    if (complete) return;
  }
  assert.fail("Pipeline never completed");
});

// Encode after capture so a slow encoder can't skip a widget update.
const files = {
  "custom-screen.gif": animation(browser),
  "responsive.png": still(responsive),
  "tool-result.png": still(result),
  // Start mid-run so even a still preview shows completed, running and queued jobs.
  "widget.gif": animation([...widget.slice(8), ...widget.slice(0, 8)]),
};
for (const [file, bytes] of Object.entries(files)) {
  writeFileSync(`media/${file}`, bytes);
  console.log(`media/${file} (${Math.round(bytes.length / 1024)} KiB)`);
}
