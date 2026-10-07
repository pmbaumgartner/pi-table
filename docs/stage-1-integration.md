# Stage 1 integration — `pi-table#82yk`

**Interactive acceptance passed, reported by Peter.** The assistant's checks
were non-interactive; Peter subsequently exercised the checklist in a real Pi
session and confirmed all items passed without errors in both regular and
fullscreen display modes.

## Reproducible baseline

- Table: `@local/pi-table` 0.0.0, starting commit
  `67939887089b7d99a726b090a1dc491815afd34f` plus this issue's working-tree changes.
- Node 24.13.1, npm 11.8.0, TypeScript 6.0.3.
- Installed CLI: Pi 1.0.4.
- Compile/source review: installed coding-agent/TUI 1.0.4 declarations,
  coding-agent `docs/extensions.md`, `docs/tui.md`, `docs/packages.md`,
  widget-placement and overlay-test examples.
- Release artifacts:
  [coding-agent 1.0.4](https://registry.npmjs.org/@earendil-works/pi-coding-agent/-/pi-coding-agent-1.0.4.tgz)
  and [TUI 1.0.4](https://registry.npmjs.org/@earendil-works/pi-tui/-/pi-tui-1.0.4.tgz).
  `package-lock.json` records their SHA-512 integrity.

These released artifacts, not moving `main` or `latest` documentation, are the
reference for the checks performed. The wildcard TUI peer range is packaging
policy, not an all-versions compatibility claim.

## Consumer API/default decisions

- Import `Table` through `@local/pi-table`. Build first to resolve its public ESM
  and declarations in `dist`; typechecking now builds first on clean checkouts.
- Both examples use `createTaskTable()` with domain-object accessors and content
  widths 20, 12 and 8. Defaults: visible headers, left alignment, one space padding
  per side, content-sized borderless plain text. Seconds explicitly align right.
  Total required width is 46 terminal columns.
- Preserve Stage 1 clipping without ellipsis, top-aligned multiline text and the
  bounded narrow-layout notice. Draft automatic sizing, borders, styling,
  overflow policies and empty-state options are not current features.
- The widget factory returns a public Pi `Container` with `panel.addChild(table)`.
  The custom-screen factory wraps a Container with render/invalidate delegation.
  The wrapper matches and displays injected `tui.select.cancel` keybindings,
  calls `done()` to resolve `ctx.ui.custom<void>()`, then the command notifies.
- Both commands gate on `ctx.mode === "tui"`, not `hasUI` (which also includes RPC).
  The table owns no input, closing, redraw scheduling or lifecycle. No timers,
  subscriptions, scrolling, overlays or disposal hook are introduced.

Live behavior and full text/presentation support remain later issues. This is
public-entry-point self-consumption, not an independent packed consumer.

## Non-interactive evidence

- `npm run check`: build/typecheck passed; 12 tests passed, zero
  failures/skips/TODOs.
- `npm pack --dry-run`: prepack build and package preview passed.
- One-off Node/Jiti smoke passed: public self-import, Container rendering,
  widget rendering/removal, custom wrapper rendering/invalidation and cancel
  completion, and RPC/print/JSON command gates with a stub UI.
- `git diff --check`: passed.

None of these checks is evidence of a real Pi terminal session.

## Interactive evidence

Peter confirmed manual verification of the checklist below, all items passing
without errors, using the installed Node and Pi in both display modes. Follow-up
commands confirmed Node **24.13.1**, CLI/coding-agent **1.0.4**, and the global
CLI's TUI dependency **1.0.4** (`node --version`, `pi --version`, and
`npm ls -g @earendil-works/pi-coding-agent @earendil-works/pi-tui --depth=1`).
The table revision is the baseline commit above plus this issue's working-tree
changes. Exact terminal dimensions were not supplied; the checklist's normal
and narrow-width cases were reported as passing. This is user-reported evidence,
not an assistant visual inspection or captured terminal transcript.

## Interactive acceptance checklist — passed by user report

1. Record actual host Node/Pi/resolved TUI versions, release or commit references,
   table revision, terminal dimensions and Pi display mode.
2. Build and load:
   ```sh
   npm run build
   pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
   ```
3. At width >=46, run `/table-demo`. Inspect Task/Status/Time headers, Build/Tests
   rows, right-aligned seconds and Container placement near the editor.
   Run `/table-demo clear` and confirm removal.
4. Run `/table-screen`. Inspect the same table, use the displayed close binding,
   confirm completion notification and usable editor focus. Reopen and close.
5. Narrow below 46 columns in both surfaces. Confirm a bounded notice and that
   closing still works. Record results and errors.

This completes `82yk`'s Stage 1 acceptance. Broader live/theme and full
text/presentation validation remains with later issues.
