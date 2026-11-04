// Run after npm run build: node benchmark/render.mjs
import { Table } from "@pmbaumgartner/pi-table";
import { performance } from "node:perf_hooks";
import os from "node:os";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const warmup = 3;
const samples = 9;
const cachedBatch = 1000;
let sink = 0;
const columns = [
  { id: "id", header: "ID", value: r => r.id, align: "right", maxWidth: 6 },
  { id: "name", header: "Name", value: r => r.name, maxWidth: 24, overflow: "ellipsis" },
  { id: "status", header: "Status", value: r => r.status, maxWidth: 10 },
  { id: "notes", header: "Notes", value: r => r.notes, minWidth: 8, grow: 2 },
];
function dataset(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: ["Compile service", "Review 界面", "Deploy café"][i % 3] + ` ${i + 1}`,
    status: ["ready", "running", "waiting"][i % 3],
    notes:
      i % 5 === 0
        ? "First line\nSecond line with detail"
        : "Deterministic task notes with extra context for wrapping.",
  }));
}
function table(rows) {
  return new Table({ rows, columns, border: "rounded", padding: 1, expand: true });
}
function consume(lines) {
  sink = (sink + lines.length + (lines[0]?.length ?? 0)) >>> 0;
}
function measure(setup, batch = 1) {
  const times = [];
  let lineCount;
  for (let i = -warmup; i < samples; i++) {
    const run = setup(); // Preparation intentionally outside timing.
    const start = performance.now();
    for (let j = 0; j < batch; j++) {
      const lines = run();
      lineCount = lines.length;
      consume(lines);
    }
    const elapsed = (performance.now() - start) / batch;
    if (i >= 0) times.push(elapsed);
  }
  const sorted = [...times].sort((a, b) => a - b);
  return {
    medianMs: sorted[Math.floor(sorted.length / 2)],
    minMs: sorted[0],
    maxMs: sorted.at(-1),
    lineCount,
    samplesMs: times,
  };
}
const results = [];
for (const count of [20, 200, 2000]) {
  const rows = dataset(count);
  const updated = rows.map((r, i) =>
    i === 0 ? { ...r, status: "changed", notes: "Updated row content that must be rendered." } : r,
  );
  for (const width of [40, 80, 120]) {
    // Observable safety checks, outside the timed samples.
    const probe = table(rows);
    const before = probe.render(width);
    const copy = probe.render(width);
    assert.notStrictEqual(before, copy);
    assert.deepEqual(before, copy);
    copy[0] = "mutated caller copy";
    assert.deepEqual(probe.render(width), before);
    assert.notDeepEqual(probe.render(width + 1), before);
    probe.render(width);
    probe.setRows(updated);
    assert.notDeepEqual(probe.render(width), before);
    results.push({
      rows: count,
      width,
      constructAndRender: measure(() => () => table(rows).render(width)),
      cachedRender: measure(() => {
        const t = table(rows);
        t.render(width);
        return () => t.render(width);
      }, cachedBatch),
      resizeAndRender: measure(() => {
        const t = table(rows);
        t.render(width);
        return () => t.render(width + 1);
      }),
      setRowsAndRender: measure(() => {
        const t = table(rows);
        t.render(width);
        return () => {
          t.setRows(updated);
          return t.render(width);
        };
      }),
    });
  }
}
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
const peer = JSON.parse(
  readFileSync(new URL("../node_modules/@earendil-works/pi-tui/package.json", import.meta.url)),
);
console.log(
  JSON.stringify(
    {
      environment: {
        date: new Date().toISOString(),
        node: process.version,
        v8: process.versions.v8,
        package: `${pkg.name}@${pkg.version}`,
        piTui: peer.version,
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        cpu: os.cpus()[0]?.model,
        logicalCpus: os.cpus().length,
        memoryGiB: os.totalmem() / 2 ** 30,
      },
      methodology: {
        warmup,
        samples,
        cachedBatch,
        units: "milliseconds per operation",
        resizeDelta: 1,
      },
      results,
      sink,
    },
    null,
    2,
  ),
);
