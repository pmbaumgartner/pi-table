# Height-budgeted inspection — `pi-table#v0z8`

## Supported surface, established before implementation

Development dependencies and actual CLI are Pi coding-agent/TUI 1.0.4, with Node
24.13.1. Public `Component.render(width)` has no height argument. Ordinary
`ctx.ui.custom()` mounts in the editor container; terminal rows are **not** its
allocated height. No constrained nested ScrollView region is allocated by this
custom-component contract. The original six-row screen's clipping was not
scrolling or a height guarantee (see the historical Stage 5 report).

The chosen surface is public `ctx.ui.custom(..., { overlay: true,
overlayOptions: { width: "100%", maxHeight: "100%", margin: 0,
anchor: "top-left" } })`. Its injected public `tui.terminal.rows` is the
available height for this margin-free full-terminal overlay. Installed
`pi-tui/dist/tui.js`, `resolveOverlayLayout` and `compositeOverlays`, resolve
percentage sizes against terminal dimensions, render at the resolved width, and
clip at the resolved maximum height. The consumer prevents that clipping by
fitting its output beforehand. Installed coding-agent
`showExtensionCustom` uses the overlay manager and the supplied completion
callback to dispose and restore focus. No application-root replacement, private
layout import, alternate renderer or terminal-control code is used by the example.

For other surfaces, an explicit host-allocated content-height API is a
prerequisite. Do not reuse terminal height for nested content. This implementation
does not invent a height budget where none exists.

## Layout API and consumer policy

`Table.measure(width)` and `render(width)` share one cached calculation. Metadata
reports total height, actual header-content height, non-row frame/message height,
and half-open physical content ranges for each logical data row. Separators are
frame lines, not part of either neighboring row. Width notices/hidden layouts
are explicitly distinguished from successfully laid-out data. Returned metadata
and rendered lines cannot mutate the cache. Setters and host invalidation clear
both together, including themed ANSI output.

The small consumer-owned `fitTablePages` adapter measures candidate slices using
the public entry point. It includes all table header/border/separator costs and
checks every prefix: automatic column sizing means candidate heights need not
be monotonic. This is intentionally small-dataset paging, not virtualization or
a large-list performance recommendation. Changing selected rows can change
column widths; the selected slice is measured and rendered in the same state.

Inspection reserves one truncated caption line and the **rendered physical
height** of configured close/paging/sort hints. It never splits a logical row.
The fixture includes an explicit multiline task. If no candidate fits, the
oversized row gets a notice page and can be passed with n/p. If the width is
insufficient, the same fallback applies. If essential hints leave no body space,
only `q: close` and, when possible, a resize notice are rendered. Unknown height
returns a close/host-prerequisite notice rather than claiming fitting. At widths
below the text's own minimum not all labels can be visible; q and configured
cancel remain active, and growing the terminal restores the view. Page index is
clamped when geometry changes, sorting resets it, reopening creates fresh state.

The overlay can cover host content while focused; it is a temporary inspection
surface, not a promise that surrounding widgets/footer also fit. The host owns
input, completion, redraws and overlay compositing. Table remains display-only.

## Automated verification

`npm run check` passed build, typecheck and all **47 tests**, with no failures,
skips or TODOs. Focused additions verify shared measurement/render caching,
independent metadata, multiline header/row ranges, frames/messages/narrow states,
setter/theme invalidation, full-row page fitting with borders/separators and an
oversized row, and host-height resize/recovery plus sorting/close/reopening.
These stub-host checks do not establish runtime focus or actual host allocation.
`git diff --check` also passed.

## Actual interactive runtime checks

A Python PTY launched the actual local Pi 1.0.4 CLI (version checked with
`node node_modules/@earendil-works/pi-coding-agent/dist/cli.js --version`), with
`pyte` 0.8.2 interpreting
the resulting ANSI stream as a terminal cell grid. This is assistant-driven
interactive runtime/emulator verification, **not human visual sign-off** or font
rasterization/contrast review. Temporary per-mode `PI_CODING_AGENT_DIR` isolated
settings; no model credentials, prompts or model calls were used.

Invocation, repeated for regular/fullscreen:

```sh
node node_modules/@earendil-works/pi-coding-agent/dist/cli.js \
  --offline --no-session --no-extensions --no-mcp --no-skills \
  --no-prompt-templates --no-context-files --no-themes --use-theme dark \
  --tui-mode regular -e ./examples/widget.ts -e ./examples/custom-screen.ts
```

Driver: `/tmp/pi-table-height-validation/validate.py` (Ruff checked/formatted).
Pi 1.0.4 captures: `/var/folders/49/l0xcvz7x4hj5_6434zsf6lhc0000gn/T/pi-table-height-0vu7n93m/`.
The same checks also passed using the global Pi 1.1.0 executable, with captures
in sibling `pi-table-height-brp341zy/`; that run alone was not used to infer the
pinned 1.0.4 surface contract.
Each mode has `raw.ansi` and named `.txt` emulator checkpoints. These temporary
artifacts are local evidence, not installed package assets.

Observed in **both modes**, with an updating widget present:

- Open at 80×30, then resize to 80×12: caption, first page, close and navigation
  hints visible. At 80×12, first page includes Task 07's two physical lines and
  all controls within 12 lines (page 1/4). Next shows page 2; previous and sorting
  work. Descending-time sort visibly starts with Task 23.
- Resize to 40×12, 20×8, 9×8, 80×3 and 80×1: the q-close hint stays visible.
  At 20×8, rows and wrapped controls fit together; below useful width or height,
  resize/recovery output replaces rows. At 80×1 only `q: close` is shown.
- Send n at each size, close with q, grow to 80×12, and reopen: fresh page 1,
  Task 01 and close hint are visible at every reopening. At useful sizes paging
  changes the caption; no navigation success is claimed when only recovery fits.
- Escape dismissal, `/table-demo clear`, and `/table-screen` are accepted after
  closing, proving editor/focus recovery. Final q and `/quit` complete normally;
  both CLI processes exit 0.

Source inspection establishes the surface contract; tests establish supported
measurement/fitting behavior; the actual PTY/emulator checks establish these
specific runtime compositions and input recovery. They do not establish every
terminal size/theme, physical color perception or compatibility beyond Pi 1.0.4.
