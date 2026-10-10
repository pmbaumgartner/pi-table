# Stage 5 rendering/display validation — `pi-table#gqza`

## Status

This report records the original non-overlay screen. Issue `v0z8` subsequently
replaced it with a managed height-budgeted overlay; see
[the current layout API and runtime validation](height-budget-validation.md).
The short-height limitation below remains historical evidence for the original
surface, not the current inspection implementation.

Automated rendering checks and actual PTY runtime checks passed as described
below. Follow-up terminal-emulator inspection establishes layout and cell-style
behavior at tested dimensions, not physical font/color perception. **Fullscreen
short-height hint visibility remains a known limitation**, described below.
Performance measurements belong to `docs/performance.md`, not this report.
No issue state is changed by this document.

## Rendering coverage

Read all current source, examples and tests. Existing tests meaningfully cover
fixed/automatic sizing, proportional allocation and tie order, caps/extreme
weights, narrow notices, wrapping/ellipsis, multiline/empty states, Unicode
clusters, normalization of data/header/message controls, border joins, padded
SGR isolation and row contexts, cache copies, invalidation/setters, atomic failed
updates, caller immutability and host-owned lifecycle/paging. Added one focused
responsive Unicode determinism test: fresh render equals resized and invalidated
render, with frozen rows and control-free width-bounded output at 0/8/12/20/60/80.
This is not a new combinatorial matrix or a claim that trusted style callbacks
are sandboxed.

## Inspected plain fixtures

These are generated table text inspected by the assistant, **not screenshots or
human review of Pi composition**. Two columns: automatic Name (minimum 2), fixed
N (2, right aligned), padding 1, rounded border; rows `東京 é`, `👩‍💻abcdef`, N=0.
At 20 columns output is content-sized (17 columns):

```text
╭──────────┬────╮
│ Name     │  N │
├──────────┼────┤
│ 東京 é   │  0 │
│ 👩‍💻abcdef │  0 │
╰──────────┴────╯
```

At 12 columns header wraps, row height follows the longest cell, and N stays
top-aligned; the long token splits without losing characters:

```text
╭─────┬────╮
│ Nam │  N │
│ e   │    │
├─────┼────┤
│ 東  │  0 │
│ 京  │    │
│ é   │    │
│ 👩‍💻a │  0 │
│ bcd │    │
│ ef  │    │
╰─────┴────╯
```

At 8 columns: `Table ne`, a bounded impossible-layout notice. These inspections
do not verify font rendering, contrast, background bleed or focus in a terminal.

## Actual Pi PTY evidence

Baseline implementation commit `a3b63de`; Node 24.13.1; actual global Pi CLI 1.0.4
(startup banner), local coding-agent/TUI dependencies pinned to 1.0.4.
Python `pty.openpty` launched the actual CLI with TERM=xterm-256color,
COLORTERM=truecolor and isolated temporary `PI_CODING_AGENT_DIR` (no personal
settings altered). No model credentials were needed; Pi warned that no models
were available. No prompts/model calls were submitted.

Invocation in each mode:

```sh
pi --offline --no-session --no-extensions --no-mcp --no-skills \
  --no-prompt-templates --no-context-files --no-themes --use-theme dark \
  --tui-mode regular -e ./examples/widget.ts -e ./examples/custom-screen.ts
# Repeat with --tui-mode fullscreen
```

Actions: open widget, wait 13 seconds; resize via TIOCSWINSZ/SIGWINCH from
80x30 to 60x30, 40x30 and back; open screen/send PageDown/s/Escape five times;
replace widget, clear, reopen, `/reload`, reopen, clear, `/quit`.
Both processes exited 0. Captured ANSI stream contains actual changing
Running/Done seconds, narrow-layout notice, fresh page 1/4 screens, descending
time sort (Task 23 before Task 05), close notifications, successful reload and
new widget starting at 0s afterward. Subsequent slash commands were accepted
following screen dismissal, providing runtime input-restoration evidence.
Regular stream contains page 2/4; fullscreen stream does not establish PageDown
navigation (sort and close do work). This initial gap was investigated and fixed
with paging alternatives in the follow-up below, not inferred away from sent keys. Transcript repaint repeats
notifications, so occurrence counts are not completion counts.

Local diagnostic captures (temporary, not committed):
`/var/folders/49/l0xcvz7x4hj5_6434zsf6lhc0000gn/T/pi-table-validation-dpfd0tuy/`
contains `regular.ansi`, `fullscreen.ansi` and stripped `.txt` companions;
`/tmp/pi-table-pty.py` records the driver. ANSI stripping is not a terminal
emulator: concatenated repaint fragments do not prove absence of screen artifacts.
These are actual Pi runtime observations, not stub-host or human visual evidence.

## Regression commands

- `npm run check`: build/typecheck and 37 tests passed, zero failures/skips/TODOs.
- `git diff --check`: passed.
- Generated the three fixtures above with Node importing `dist/index.js`.
- Executed `python3 /tmp/pi-table-pty.py`: both actual CLI sessions exited 0.

## Follow-up: objective runtime gaps and emulator inspection

Used a temporary Python virtualenv with `pyte` 0.8.2 to interpret the incremental
ANSI output as a terminal cell grid, saving each checkpoint's display text and
foreground/background/bold cell state. This is actual terminal-emulator
inspection by the assistant, not a claim of human screenshot review. The tested
live tables contain ASCII text; emoji/font rasterization remains outside this
emulator evidence. Default terminal colors were not answered by this PTY, so
physical contrast against a user's actual background is not established.

Drivers `/tmp/pi-table-runtime2.py` and `/tmp/pi-table-runtime3.py` each exercised
both modes with isolated per-mode config directories. Final captures:
`/var/folders/49/l0xcvz7x4hj5_6434zsf6lhc0000gn/T/pi-table-runtime3-6xwcsx33/`
contains `regular/` and `fullscreen/`, raw ANSI and numbered `.txt`/`.json`
checkpoints. Earlier follow-up captures use sibling `pi-table-runtime2-72iri24a`.
No global settings/theme files were touched. Invocation otherwise matches above,
but enables theme discovery and selects isolated user theme `probe`.

Observed in **both modes**:

- Active widget headers changed from red `ff0000` to green `00ff00` by atomic
  replacement of the watched user-theme file. While the screen remained open,
  replaced the entire dark palette with the light palette (accent `0000ff`).
  Existing widget and screen headers became blue, success cells changed from
  `68b78d`/`254131` to `337e58`/`dee9e1`, and queued cells changed from
  `9da5a9`/`34383a` to `677176`/`e4e5e6`, without recreating the screen.
- Pages 2/4, 3/4 and 4/4 showed the expected six-row slices; another next action
  stayed at 4/4; five previous actions stayed at 1/4. Sorting reset to page 1/4.
- Screen resized through 60x30, 40x30, 80x12 and back to 80x30. At 40 columns
  the notice and wrapped hints fit; next/previous and Escape still worked.
  Reopening restored fresh page/order state. At 80x30 the caption, six aligned
  rows and hints were visible with neutral neighboring host text. Inspected
  cell backgrounds outside the table's 46 columns were default, not leaked.
- Two consecutive `/reload` cycles removed the active widget; after a further
  two-second wait it stayed absent; reopening started new work from zero.
  `/new` likewise cleared the widget, it remained absent after waiting, and
  `/table-demo` worked in the new session. Clear removed it; `/quit` exited 0.
  No production instrumentation was added. Observable cleanup plus existing
  fake-timer lifecycle tests supports cleanup, not proof about all latent work.
- Closing at narrow and short dimensions restored the editor and accepted the
  next slash command. Both follow-up drivers' processes exited 0.

### Reproduced fullscreen paging problem and minimal fix

Correct legacy PageDown (`ESC [ 6 ~`) reaches the screen in regular mode but
leaves it at page 1/4 in fullscreen. Installed TUI 1.0.4
`dist/tui-alt-screen.js:handleViewportInput` consumes `tui.altScreen.pageDown`
and `pageUp` before focused non-overlay input; `dist/keybindings.js` explicitly
states these bindings intentionally shadow unmodified editor keys. This is a
host ownership conflict, not an incorrectly encoded key.

The example now also accepts and displays `n` (next) and `p` (previous), retaining
configured selection bindings without intercepting host viewport scrolling.
The existing example test checks both alternatives. Actual fullscreen sessions
verified all four pages and both bounds with these keys. Native PageDown remains
host scrolling by design; it is not claimed to page this non-overlay screen.

### Remaining limitation / acceptance decision

At **80x12 fullscreen**, the six task rows and caption are visible but Pi clips
the bottom key hint and part of surrounding widget/footer composition. At the
same size regular mode retains the hint, with earlier content in scrollback.
Keys `n`, `p` and Escape still work in both modes, including close/reopen, and
resizing back restores the full composition. This confirms the Stage 4 documented
width-only/custom-surface height boundary; six-row paging is not a constrained
viewport. Do not claim uniformly usable visual composition at arbitrary short
heights or full display-quality acceptance. A managed height-aware surface would
be a separate design decision, not timer instrumentation or a new table renderer.
No additional requirement for human sign-off is imposed: the assistant has
inspected the actual emulated composition and recorded its concrete limitation.

Final checks after the paging fix: `npm run check` passed build/typecheck and all
37 tests (zero skips/TODOs); `git diff --check` passed. Parent owns acceptance and
issue state.
