# Rendering performance

## Reproduce

From the repository root, with dependencies installed and Node >=24:

```sh
npm run build
node benchmark/render.mjs > performance.json
npm run check
```

The benchmark imports `Table` through the public `@local/pi-table` package export, not source internals. JSON output includes every sample, summary statistics, environment and physical line counts. No timing thresholds are imposed.

## Workload and method

Deterministic datasets contain 20, 200 or 2000 rows and four columns: numeric ID (right aligned), name (ellipsis, including café and CJK text), status, and wrapping notes. Every fifth note has an explicit newline; other notes contain a longer sentence. Rounded borders, headers, one-space padding and surplus expansion are enabled; no theme callbacks are used. Widths are 40, 80 and 120 terminal columns, independent of the actual terminal.

Each scenario has three discarded warmup samples and nine measured samples, in fixed row-count/width/scenario order. Timing uses Node's monotonic performance.now(); preparation is outside the interval unless noted:

- **Initial:** construct a fresh Table and render it once (includes constructor validation).
- **Cached:** prime a table at the target width, then time 1000 unchanged renders per sample and divide by 1000. Each call returns the public defensive array copy; this is not an internal cache lookup-only measurement.
- **Resize:** prime at the target width, then render once at width + 1. Every sample starts with a newly primed table, so every timed render actually changes width.
- **Update:** prime at the target width, then time setRows plus render at that width. A prebuilt replacement array changes the first row's status and notes; setRows invalidates the cache. Dataset construction is excluded.

Every output is consumed by accumulating its line count and first-line length in a reported checksum. This adds small bookkeeping overhead but excludes terminal writes. Untimed assertions verify distinct unchanged output arrays, caller-copy isolation, changed resize output and changed updated output. The cached batches include allocation/GC effects; they do not deep-copy strings or scan every output line. No forced GC or process isolation is used.

## Measured results

Run completed 2026-10-07T03:13:27.546Z. Environment: @local/pi-table@0.0.0, pi-tui 1.0.4; Node v24.13.1, V8 13.6.233.17-node.40; macOS/Darwin 23.5.0 arm64; Apple M1, 8 logical CPUs, 8 GiB RAM. Build used installed TypeScript 6.0.3. This was a shared development machine, not a controlled idle host.

Times below are **median [minimum–maximum] milliseconds per operation**, nine samples. Cached samples are batch averages, not individual-call latency percentiles. Lines are initial/resize physical output lengths.

| Rows | Width | Initial | Cached copy | Resize (+1) | Row update | Lines |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | 40 | 3.6026 [3.0895–15.3310] | 0.0002 [0.0002–0.0039] | 4.7174 [2.8927–65.6072] | 4.5061 [2.5164–8.0759] | 84/84 |
| 20 | 80 | 1.9972 [1.7927–13.0634] | 0.0001 [0.0001–0.0002] | 3.4452 [1.7950–11.2483] | 2.4878 [1.7975–11.9808] | 44/44 |
| 20 | 120 | 2.5925 [1.5660–33.0042] | 0.0001 [0.0001–0.0002] | 2.6155 [1.7680–20.0858] | 2.1286 [1.8290–5.7045] | 28/28 |
| 200 | 40 | 48.6982 [31.3233–89.8615] | 0.0040 [0.0004–0.0094] | 73.8570 [23.5518–84.1954] | 74.2880 [24.4582–190.4102] | 792/792 |
| 200 | 80 | 34.7655 [20.8260–69.3360] | 0.0003 [0.0002–0.0074] | 52.8751 [26.1054–109.1205] | 35.2684 [21.1353–94.8438] | 405/404 |
| 200 | 120 | 34.1687 [17.0322–97.3857] | 0.0002 [0.0002–0.0081] | 35.6820 [22.8269–68.8910] | 22.4821 [18.4478–40.4580] | 244/244 |
| 2000 | 40 | 528.3275 [418.9191–661.0893] | 0.1121 [0.0348–0.2008] | 405.5671 [317.3342–559.3120] | 447.5132 [332.5264–678.7815] | 7872/7872 |
| 2000 | 80 | 355.0358 [313.6176–446.2064] | 0.0310 [0.0015–0.0515] | 370.9760 [326.0633–520.9098] | 379.6757 [322.6719–716.9824] | 4005/4004 |
| 2000 | 120 | 287.7188 [217.3316–492.1668] | 0.0010 [0.0008–0.0252] | 260.4269 [219.9736–299.2922] | 272.9977 [235.9705–306.7010] | 2404/2404 |

## Interpretation and limitations

In this workload, the 2000-row initial-render medians were 288–528 ms versus 2.0–3.6 ms for 20 rows. Narrower widths produced more wrapped physical lines (7872 at width 40 versus 2404 at width 120 for 2000 rows). Cached copying was much cheaper than rebuilding, but is not zero-cost: the public API copies the output array, whose length grows with physical lines. Resize and one-row update still rebuilt the table and had costs of the same order as initial rendering.

Reuse the same Table between unchanged host redraws to benefit from caching. Avoid unnecessary invalidation; use setRows when data actually changes, and measure representative content and host redraw frequency before choosing a row budget. These observations do not establish a universal row limit or justify a particular optimization.

For this workload, start live status widgets with tens of rows. At 200 rows,
rebuilds took tens of milliseconds; batch changes rather than rebuilding on
every input event. At 2000 rows, use infrequent refreshes or host-owned paging
that passes only the current page to Table. Narrow wrapping columns substantially
increase physical output, so test the narrowest supported width before choosing
a page size. These are practical starting points, not enforced API limits.

An independent review rerun completed at 2026-10-07T03:16:10.073Z on the same
environment, with all benchmark assertions passing. Initial-render medians were
1.34–2.20 ms (20 rows), 12.35–24.39 ms (200 rows), and 265.20–320.07 ms
(2000 rows). The variation reinforces the shared-host caveat rather than
establishing a tighter guarantee.

The large sample ranges show substantial runtime/host noise. Scenario order, JIT, allocation and GC can affect comparisons; differences between resize and initial medians should not be treated as intrinsic speedups. This is one dataset, one machine and one run, not a throughput guarantee. It does not measure memory peaks, terminal painting, host scheduling, theme callbacks, pathological Unicode, or interactive frame latency. The consumed checksum deliberately avoids full downstream output processing.

Table renders all rows to physical lines. A host can scroll or clip those lines, but that is **not virtualization** and does not avoid the table's initial/invalidated full-render work. This benchmark makes no virtualization or speculative optimization proposal.

Verification for this run: npm run check passed (typecheck/build and 36 tests, zero failures).
