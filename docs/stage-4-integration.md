# Stage 4 live examples — `pi-table#2ydg`

## Status and automated evidence

Implementation ready; **interactive acceptance pending**. No interactive terminal
tool or `tmux` is available in this execution environment. Prior Stage 1 manual
and Stage 3 manual evidence do not verify these changed examples.
Do not mark Stages 1–4 as a usable milestone until their runtime checks pass.

Baseline: Node 24.13.1, Pi coding-agent/TUI 1.0.4, TypeScript 6.0.3.
The installed 1.0.4 docs, examples and declarations are the integration reference,
not moving upstream `main` docs. `package-lock.json` records exact artifacts.

`test/examples.test.mjs` loads the real TypeScript examples using Jiti and a stub
extension host. It checks changing rendered rows, one redraw per tick, replacement,
clear, repeated disposal, session cleanup, theme invalidation through wrappers,
width bounds, paging limits, sort order, completion once, late input and reopening.
These checks cannot establish focus restoration, visual quality, actual lifecycle
dispatch or host layout behavior.

`npm run check` passed build/typecheck and all **36 tests** (zero skips/TODOs).
`git diff --check` passed. No manual runtime results are recorded.

## Ownership

- The widget simulates Build/Tests work on a 12-second loop. Each tick replaces
  rows and theme callbacks, then requests one render via the injected TUI.
- The widget wrapper owns its interval and idempotent `dispose`. Explicit clear
  and replacement stop it; `session_shutdown` handles reload, session replacement
  and exit, with defensive cleanup on `session_start`. No resources start during
  extension registration. Pi owns lifecycle event registrations.
- Both wrappers delegate invalidation to their Container and table. Styling reads
  `ctx.ui.theme`, not a retained theme object. The host must invalidate cached output
  when the theme changes.
- The inspection screen owns its 24 rows, sort order, page index, key handling and
  completion. Six rows are passed to the table; the table never sorts or pages.
  The screen creates no interval or subscription. Cancel calls the supplied
  `done()`; disposal guards against late input.
- Both commands are terminal-only (`ctx.mode === "tui"`).

## Manual acceptance checklist

Record the table revision, `node --version`, `pi --version`, resolved Pi/TUI
versions, terminal dimensions, theme and display mode with the results.

```sh
npm run check
pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
```

Run in **regular and fullscreen** modes:

1. Run `/table-demo`. Watch at least 12 seconds: Build runs, Tests starts,
   both complete, then restart. Confirm elapsed seconds and colors update.
2. Run `/table-demo` again several times. Confirm updates do not accelerate.
   Run `/table-demo clear`, wait, and confirm it stays gone. Reopen it.
3. Resize through 80, 60, below 46 columns and a short-height terminal. Check
   width-bounded notices, restored table output, no broken lines and usable editor.
4. Switch light/dark themes through `/settings` while the widget is active.
   Confirm headers/status backgrounds change with the rest of Pi without stale
   colors. For the screen, reopen after switching; also hot-reload an active user
   theme or change terminal appearance with an automatic theme while it is open
   to exercise invalidation without recreating the component.
5. Run `/table-screen`. Inspect pages 1–4, try moving past either end, toggle
   `s` sorting, and confirm descending seconds and page reset. Resize while open.
   Page keys and close must remain usable with the narrow-layout notice.
6. Close with the displayed cancel binding. Confirm exactly one completion
   notification and usable editor focus. Repeat opening/closing at least five times;
   page/sort state must start fresh.
7. With the live widget active, run `/reload`. Confirm the old widget disappears,
   no old interval resurrects it or requests continuing updates, and `/table-demo`
   starts one new loop. Repeat reload, then clear, switch/new session and exit.
   Check for errors or lingering work on all cleanup paths.

Record failures rather than inferring a pass from automated tests.

## Scrolling boundary

The shipped inspection example uses **host-owned paging**, not scrolling.
The ordinary `render(width)` delegation has no allocated height and is not proof
of bounded layout. Page size limits logical rows only; wrapped captions/hints and
short terminals can still exceed the available area. Scrolling is not virtualization.

Source review of the installed **1.0.4** artifacts establishes the compatible
public constrained surface: an application-owned alternate-screen layout root,
via `isViewportTUI(tui)` and `tui.setLayoutRoot(new VStack(...))` with a
`ScrollView` assigned a bounded region. It does **not** establish a safely managed
extension custom-screen surface for that layout:

- `pi-tui/README.md`, “Alternate-screen viewport layouts”: direct `render(width)`
  of the stack/scroll components emits an unbounded document. Constraints are
  applied by the alternate-screen layout engine.
- `pi-tui/dist/tui.d.ts` exports `ViewportTUI.setLayoutRoot(Component | undefined)`;
  the ordinary `Component` contract supplies width only. `dist/index.d.ts`
  exports this root API but not the internal layout-node symbol/frame renderer.
- `pi-coding-agent/dist/modes/interactive/interactive-mode.js`,
  `showExtensionCustom`: non-overlay custom components are mounted inside the
  existing `editorContainer`, not installed as layout roots. The Container calls
  child `render(width)`; fullscreen surrounding clipping does not turn a nested
  ScrollView into its own constrained viewport.
- `pi-tui/dist/tui.js`, `compositeOverlays`: overlays likewise call `render(width)`,
  then slice returned lines to `maxHeight`. This is clipping, not a scrolling
  layout allocation.
- `pi-tui/dist/components/scroll-view.js`, `render`: delegates to the whole child
  document. Even manually calling its public `updateLayout` does not make this
  render method emit a viewport.

Replacing Pi's application root would take over unrelated host layout and falls
outside the `custom()` completion/restoration contract. This example therefore
does not do it, deep-import private layout machinery, or create a second TUI.
Bounded ScrollView integration is not demonstrated or runtime-verified here.
Use the documented paging example until a compatible managed extension surface
is available and verified.
