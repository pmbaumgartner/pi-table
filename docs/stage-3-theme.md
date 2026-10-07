# Stage 3 theme acceptance (passed)

Automated baseline: Pi coding-agent/TUI 1.0.4, TypeScript 6.0.3;
record `node --version` and `pi --version` with interactive evidence.
`npm run check` checks compilation and ANSI-state/render contracts, not real UI.

Installed references reviewed: `docs/extensions.md`, `docs/tui.md`, widget-placement,
custom-footer and overlay-test examples; public `ExtensionUIContext.theme` declaration.
In `dist/modes/interactive/interactive-mode.js`, the UI theme getter returns the
current theme; the theme watcher invalidates the host TUI and requests a render.
Both examples use `() => ctx.ui.theme`; no private event or resource is installed.

## Real-session checklist

1. `npm run build`, then
   `pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts`.
2. `/table-demo`: confirm accent headers, Running success/background and Queued
   muted/pending background; padding shares each cell background. No color leaks
   into adjacent host/editor output. Fixture remains 46 columns.
3. Change between contrasting themes via `/settings` while the widget remains
   mounted. Confirm existing colors change without rerunning `/table-demo`.
4. `/table-screen`: confirm it reflects the current theme; close using displayed
   cancel binding. Switch theme, reopen, and confirm new colors and focus restoration.
   Custom screen owns input, so do not expect `/settings` while it is open.
5. Resize to 80 and 60 columns and below 46: rows remain bounded; below 46 shows
   the plain bounded notice. Confirm backgrounds do not spill beyond row ends.
6. Repeat regular/fullscreen modes; `/table-demo clear` removes the widget.
   Record theme names, versions, modes, results and any screenshot/ANSI capture.

**Interactive evidence: user-reported pass.** After opening this checklist, Peter
reported “all clear!” for the requested real-session checks. This supplies the
manual acceptance for pi-table#gp7q, including theme replacement and style isolation.
The agent did not directly observe the session. Specific theme names, runtime
version output, terminal dimensions and captures were not supplied; the automated
baseline above is not an independently confirmed interactive-session version.
Multiline filler backgrounds, header/border isolation, sanitized controls and
pathological combining-cluster clipping are covered by automated ANSI tests;
the minimal host fixture deliberately retains its original rows and widths.
