# Pi Table

A small, composable TypeScript table component for Pi extension interfaces.

The goal is to make structured data easy to display in status widgets, inspection screens, and other extension-owned panels—without asking each extension author to manage terminal geometry or escape sequences.

The display component implements sizing, wrapping/ellipsis, borders, structural
styling and cached updates. The API remains provisional until release approval.
The package is private: `@local/pi-table` **0.0.0**, **UNLICENSED**; publication
is not authorized.

## Public API

```ts
import { Table, type TableColumn, type TableTheme } from "@local/pi-table";

type Task = { name: string; seconds: number };
const columns: readonly TableColumn<Task>[] = [
  { id: "name", header: "Task", value: task => task.name, minWidth: 4 },
  { id: "time", header: "Time", value: task => `${task.seconds}s`,
    width: 8, align: "right", overflow: "ellipsis" },
];
const theme: TableTheme<Task> = { header: text => text };
const table = new Table<Task>({
  columns, rows: [{ name: "Build", seconds: 3 }], theme,
  border: "rounded", expand: true,
});

const lines: string[] = table.render(80);
table.setRows([{ name: "Build", seconds: 4 }]);
table.setColumns(columns);
table.setTheme(theme); // Pass {} to remove decorators.
table.invalidate();    // Also required after external dependency mutations.
// In a Pi host update handler, request a redraw after batching changes:
// tui.requestRender();
```

`new Table<Row>(options: TableOptions<Row>)` requires `columns` and `rows`.
Optional settings are `border`, `showHeader`, `showRowSeparators`, `padding`,
`expand`, `emptyText` and `theme`; their defaults and constraints are below.
`render(width: number): string[]` and `invalidate(): void` retain their binding
when passed to a component wrapper. `setRows(readonly Row[])`,
`setColumns(readonly TableColumn<Row>[])` and `setTheme(TableTheme<Row>)` return
`void`; other options are constructor-only. There is no disposal or input API.

The entry point exports `Table` and the types `CellValue`, `Alignment`,
`CellOverflow`, `BorderStyle`, `CellContext<Row>`, `TableColumn<Row>`,
`TableOptions<Row>` and `TableTheme<Row>`. Accessors return literal strings,
numbers, booleans, `null` or `undefined`: `0` and `false` remain visible, while
nullish values become empty cells. Importing the library registers no commands
and starts no timers; only the explicitly loaded examples do so.

## Current rendering

Columns may specify a positive safe integer `width` in terminal columns, excluding padding, or omit it for automatic sizing. Fixed widths exclude `minWidth`, `maxWidth`, and `grow`. Automatic columns have a positive safe integer minimum (default 1), an optional positive safe integer maximum at least that minimum, and finite nonnegative `grow` (default 1). Column IDs must be unique. Invalid constructor/setColumns configurations throw; a failed setter preserves the previous columns. Padding and render width must be nonnegative safe integers. Headers are shown by default; alignment defaults to left (`center` and `right` are also supported), with one space of horizontal padding per side (`padding: 0` removes it). Rows and headers support top-aligned multiline text and share literal-text normalization. Cells wrap by default using Pi word wrapping (long tokens split at grapheme boundaries); `overflow: "ellipsis"` truncates each explicit line with `…`. Explicit newlines, including blanks, are retained. In wrapping mode an indivisible glyph wider than its column becomes `?`, preserving later content. Pi wrapping may discard whitespace at wrap boundaries. CRLF/CR become LF, tabs become four spaces, and terminal sequences/controls are stripped.

Output is content-sized by default. Natural widths use the longest normalized individual header/cell line (hidden headers do not contribute). After reserving fixed widths, minima, padding and border overhead, available space is distributed proportionally toward capped natural widths, with largest-remainder ties resolved in column order. `expand: true` distributes any remaining surplus by grow weight among automatic columns, respecting caps; `grow: 0` opts out only of surplus, not natural sizing. Columns are never dropped or shrunk below their minima. If fixed widths, minima, padding and borders cannot fit, a clipped `Table needs at least N columns` notice is rendered instead. Width zero or no columns returns no lines. With no rows, enabled headers are followed by `emptyText` (default `"No rows"`). Empty normalized text suppresses the message. Each explicit message line is ellipsized to the actual allocated table width, not the terminal width. The host owns row order and redraw scheduling.

As a final safety bound, assembled lines are clipped at grapheme boundaries if
joining unusual combining clusters to padding or neighboring cells increases
their visible width beyond the supplied render width.
If ANSI boundaries also prevent safe slicing, that exceptional line is rendered
without styling and clipped once more; normal styled rows retain their colors.

### Borders and separators

`border` defaults to `"none"` (the original unframed output). `"simple"` uses
Unicode square corners, `"rounded"` uses rounded outer corners with the same
single-line grid, and `"ascii"` uses `+`, `-`, and `|`. Borders reserve one
terminal column per edge/junction (number of columns plus one). A bordered
header is separated from the body automatically. `showRowSeparators: true`
adds rules between logical data rows, never between wrapped physical lines.
Without borders these rules are continuous `─` lines across the allocated
width; no header rule is added. Center alignment puts half the spare spaces
on the left (rounded down), and the remainder on the right.

Empty messages span the bordered interior, excluding outer edges, and are
ellipsized per explicit line and padded to that interior width. Header-to-empty
joins point upward; the bottom of a spanning message has no column joins.
A suppressed empty message leaves a header-only frame when headers are shown;
with hidden headers it returns no lines, not an empty frame. The usual
zero-width/no-columns and impossible-width behavior takes precedence.

### Theme callbacks

`theme.header(text, columnId)`, `theme.cell(text, { row, rowIndex, columnId })`
and `theme.border(text)` are trusted synchronous, side-effect-free SGR decorators.
They must preserve visible text and width and must not emit terminal actions.
Layout and sanitization happen first; header/body callbacks receive the full
aligned, padded physical segment, including multiline filler blanks. Changed
segments start/end with neutral SGR so unclosed styles cannot bleed into neighbors.
Identity callbacks retain plain output. Empty messages have no row context and
remain unstyled, while their borders are styled. `setTheme` replaces callbacks.
Accessors and theme callbacks must be pure and synchronous.

### Cache and updates

The table caches only the most recent successful render width and output, returning
an independent shallow array copy on every render. Changing width rebuilds output.
`setRows`, `setColumns`, and `setTheme` always invalidate, even when passed the same
object references; a failed `setColumns` leaves state and cached output unchanged.
External mutations to rows, columns, formatter dependencies, or the host theme require
a setter or `invalidate()` before rendering again. The host must also schedule redraw
(e.g. `requestRender()`); invalidation alone does not redraw. The renderer owns no
resources and needs no disposal hook. See the
[Stage 3 manual checklist](docs/stage-3-theme.md).

## Integration examples

Build before loading the examples: their shared fixture imports `Table` through
the package's public `@local/pi-table` entry point, not `src/`.

```sh
npm run build
pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
```

- `/table-demo` shows simulated Build/Tests work, updating once per second and
  restarting every 12 seconds. Its wrapper embeds the table in a Pi `Container`.
  Row/theme setters are batched before one injected `tui.requestRender()`.
- `/table-demo clear` stops the timer and removes the widget. Re-running the
  command replaces the previous widget; disposal and session shutdown also stop it.
- `/table-screen` inspects 24 simulated tasks, six per page. Use the displayed
  `p`/`n` previous/next keys or configured page bindings (Page Up/Down by default);
  fullscreen Pi reserves unmodified Page Up/Down for host viewport scrolling.
  `s` toggles descending
  elapsed-time sorting and resets to page one. Sorting and slicing belong to the host.
  Use the displayed close binding (Escape by default). The host wrapper handles
  input and calls Pi's completion callback; the table owns neither input nor closing.
  Completion restores the editor and posts a notification.

Both commands require `ctx.mode === "tui"`; `hasUI` alone would also allow RPC.
The three content widths are 20, 12 and 8, totaling **46 terminal columns**
with default padding. Narrower widths show the bounded notice, not responsive
column sizing. The fixture resolves semantic header/status/background colors from the current
`ctx.ui.theme` on every uncached render, rather than retaining a replaced theme object.
After external theme changes, invalidate the table and request a host redraw. Titles, key hints, lifecycle and redraws belong to the
consumer. Widget timers are stopped idempotently on removal, replacement, disposal,
session replacement and reload/shutdown. The screen creates no live resources.
The table itself still needs no disposal hook.

The inspection example demonstrates **paging, not scrolling or virtualization**.
It uses the ordinary width-only custom surface, so six rows do not guarantee a
height-bounded viewport on short terminals. See the
[Stage 4 checks and surface limitations](docs/stage-4-integration.md).

**Verification boundary:** compile/build and non-interactive smoke checks pass
against Pi coding-agent/TUI **1.0.4**, Node **24.13.1** and TypeScript **6.0.3**.
Peter reported that the real-session Container/widget/custom-screen checklist
passed without errors in both regular and fullscreen display modes.
See [Stage 1 evidence](docs/stage-1-integration.md) for release references and
the distinction between automated and user-reported checks.
This is not yet a packed, independent consumer test.
Stage 4 automated integration checks use a stub host. Additional actual Pi PTY
checks observed live updates, widget resizing, reopening and reload in both
modes; see [Stage 5 evidence and remaining checks](docs/stage-5-validation.md).
Follow-up checks covered active theme replacement, all pages/end bounds,
screen resize, repeated reload and new-session cleanup. Actual terminal-emulator
grids and cell styles were inspected. Stages 1–4 are verified at the recorded
dimensions, not arbitrary terminal sizes: at 80×12 fullscreen, bottom key hints
are clipped, though paging/close work and resizing restores the composition.
Physical font rendering and contrast against a user's terminal background were
not inspected.

## Design principles

- **Composable:** use Pi's public component interfaces rather than introduce another UI framework.
- **Display-focused:** the table owns presentation; the host owns fetching, ordering, input, scrolling, redraw scheduling, and lifecycle.
- **Literal text:** treat data as text, not markup or terminal commands; keep styling explicit.
- **Small API:** favor declarative columns and bulk row updates over multiple competing state models.
- **Safe to import:** no automatic command registration, background tasks, or UI side effects.

Selection, editing, sorting controls, virtualization, and automatic chat or tool integration are outside the initial scope.

## Development

Use Node.js 24 and npm:

```sh
npm ci
npm run check
npm pack --dry-run
```

Implementation work and acceptance criteria are tracked in Kata project `pi-table`, under milestone `c8x2`. Run `kata show c8x2` for the roadmap.

## Validation and release gates

Use [rendering validation](docs/stage-5-validation.md) and
[performance guidance](docs/performance.md) for recorded checks and practical
limits; do not infer a supported row count from the demo. An uncached render
processes the supplied dataset; the one-width cache is not virtualization.
The [packed-consumer report](docs/packed-consumer.md) records actual tarball
installation, public imports, declaration checks and remaining acceptance gates.

The tested development baseline is Node **24**, Pi coding-agent/TUI **1.0.4**
and TypeScript **6.0.3**. The wildcard TUI peer dependency is packaging policy,
not evidence of compatibility with other Pi versions.

Before release, the owner must choose and approve a publishable package name
(and scope ownership), choose a license and approve its terms, and explicitly
authorize publication. Keep `private: true`, `@local/pi-table` 0.0.0 and
`UNLICENSED` until those decisions are made. An independent packed consumer
passed public-import/declaration checks and actual updating-table PTY checks in
both Pi modes; see its report for exact artifacts and evidence boundaries.
These technical checks do not authorize publication or settle owner decisions.
