# Pi Table

A small, composable TypeScript table component for Pi extension interfaces.

The goal is to make structured data easy to display in status widgets, inspection screens, and other extension-owned panels—without asking each extension author to manage terminal geometry or escape sequences.

The display component implements sizing, wrapping/ellipsis, borders, structural
styling and cached updates. The API remains provisional until release approval.
The package is private: `@local/pi-table` **0.1.0**, licensed under
[MIT](LICENSE). The owner approved this version and license for continued local
manual testing; the package name is retained for testing, not approved for a
public release. Publication is not authorized.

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
const layout = table.measure(80); // Same cached layout; layout.height === lines.length.
table.setRows([{ name: "Build", seconds: 4 }]);
table.setColumns(columns);
table.setTheme(theme); // Pass {} to remove decorators.
table.setOptions({ columns, rows: [] }); // Full replacement: defaults, no theme.
table.invalidate();    // Also required after external dependency mutations.
// In a Pi host update handler, request a redraw after batching changes:
// tui.requestRender();
```

`new Table<Row>(options: TableOptions<Row>)` requires `columns` and `rows`.
Optional settings are `border`, `showHeader`, `showRowSeparators`, `padding`,
`expand`, `emptyText` and `theme`; their defaults and constraints are below.
`render(width: number): string[]`, `measure(width: number): TableMeasurement`
and `invalidate(): void` retain their binding
when passed to a component wrapper. `setRows(readonly Row[])`,
`setColumns(readonly TableColumn<Row>[])` and `setTheme(TableTheme<Row>)` return
`void`. `setOptions(options: TableOptions<Row>): void` replaces the entire
configuration, not a partial patch: `columns` and `rows` are required, omitted
optional settings reset to their defaults, and omitting `theme` removes styling.
Use the convenience setters to change only rows, columns or theme. There is no
disposal or input API.

The entry point exports `Table`, `sortRows`, and the types `CellValue`, `Alignment`,
`CellOverflow`, `BorderStyle`, `CellContext<Row>`, `TableColumn<Row>`,
`TableOptions<Row>`, `TableTheme<Row>`, `TableMeasurement`, `TableRowRange`,
`SortDirection` and `RowSortOptions`.
Accessors return literal strings,
numbers, booleans, `null` or `undefined`: `0` and `false` remain visible, while
nullish values become empty cells. Importing the library registers no commands
and starts no timers; only the explicitly loaded examples do so.

## Row sorting

`sortRows(rows, columns, { columnId, direction })` returns a new array of the
original rows. `SortDirection` is `"ascending" | "descending"`; ties preserve
input order in both directions. Supply a pure synchronous `compare(a, b)` on
sortable columns, returning a negative/zero/positive number like `Array.sort`.
Comparators receive underlying rows, never formatted cells; there is no lexical
fallback. `Table` ignores comparator metadata and never sorts automatically.

```ts
import { sortRows, type TableColumn } from "@local/pi-table";

const definitions: readonly TableColumn<Task>[] = [
  { id: "time", header: "Time", value: row => `${row.seconds}s`,
    compare: (a, b) => a.seconds - b.seconds },
];
// Sort the entire dataset BEFORE slicing or fitting height-budgeted pages.
const ordered = sortRows(rows, definitions, {
  columnId: "time", direction: "descending",
});
table.setRows(ordered.slice(pageStart, pageEnd));
```

Keep full sorting definitions separately from any responsive display subset so
hidden columns remain sortable. Unknown IDs throw `Error` with
`Unknown sort column ID: "<id>"`; columns without `compare` throw `Error` with
`Sort column "<id>" has no comparator`, even for empty input. Consumers own sort
state, input, paging, and redraw requests; the helper mutates neither rows nor
columns (comparators must also avoid mutation).

## Current rendering

Columns may specify a positive safe integer `width` in terminal columns, excluding padding, or omit it for automatic sizing. Fixed widths exclude `minWidth`, `maxWidth`, and `grow`. Automatic columns have a positive safe integer minimum (default 1), an optional positive safe integer maximum at least that minimum, and finite nonnegative `grow` (default 1). Column IDs must be unique. Invalid constructor/setOptions/setColumns configurations throw; a failed replacement preserves the previous configuration and successful cached layout. Padding and render width must be nonnegative safe integers. Headers are shown by default; alignment defaults to left (`center` and `right` are also supported), with one space of horizontal padding per side (`padding: 0` removes it). Rows and headers support top-aligned multiline text and share literal-text normalization. Cells wrap by default using Pi word wrapping (long tokens split at grapheme boundaries); `overflow: "ellipsis"` truncates each explicit line with `…`. Explicit newlines, including blanks, are retained. In wrapping mode an indivisible glyph wider than its column becomes `?`, preserving later content. Pi wrapping may discard whitespace at wrap boundaries. CRLF/CR become LF, tabs become four spaces, and terminal sequences/controls are stripped.

Output is content-sized by default. Natural widths use the longest normalized individual header/cell line (hidden headers do not contribute). After reserving fixed widths, minima, padding and border overhead, available space is distributed proportionally toward capped natural widths, with largest-remainder ties resolved in column order. `expand: true` distributes any remaining surplus by grow weight among automatic columns, respecting caps; `grow: 0` opts out only of surplus, not natural sizing. Columns are never dropped or shrunk below their minima. If fixed widths, minima, padding and borders cannot fit, a `Needs width N` notice, ellipsized with `…` when clipped, is rendered instead. Width zero or no columns returns no lines. With no rows, enabled headers are followed by `emptyText` (default `"No rows"`). Empty normalized text suppresses the message. Each explicit message line is ellipsized to the actual allocated table width, not the terminal width. The host owns row order and redraw scheduling.

As a final safety bound, assembled lines are clipped at grapheme boundaries if
joining unusual combining clusters to padding or neighboring cells increases
their visible width beyond the supplied render width.
These exceptional lines are rendered without styling so clipping cannot discard
a decorator’s closing codes; normal styled rows retain their colors.

For zero-row tables, the longest normalized `emptyText` line also contributes
to natural spanning width, even with hidden headers. After header sizing, any
remaining message deficit is shared equally across automatic columns, ignoring
`grow`, redistributing at `maxWidth` caps, and resolving remainder ties in column
order. Fixed widths remain authoritative. All column padding and internal border
junction space count toward the message span; outer borders do not. Growth stops
at the message width, caps, or render-width budget, whichever comes first.
`expand` then applies its usual surplus policy. Suppressed messages contribute
no width; genuinely constrained messages still ellipsize.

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

`theme.header(text, columnId)`, `theme.cell(text, { row, rowIndex, columnId })`,
`theme.emptyText(text)` and `theme.border(text)` are trusted synchronous,
side-effect-free SGR decorators.
They must preserve visible text and width and must not emit terminal actions.
Layout and sanitization happen first; header/body callbacks receive the full
aligned, padded physical segment, including multiline filler blanks. Decorators
must close their own attributes (for example, Pi helpers use `39m`
for foreground and `22m` for bold). The table adds no full SGR resets, preserving
backgrounds inherited from a parent `Box`; avoid `0m` in decorators when inheriting
parent styling.
Identity callbacks retain plain output. `emptyText` receives each normalized,
ellipsized physical message line, including explicit blanks and bordered interior
filler (but no border glyphs). It has no row context and uses the same decorator contract;
without it messages remain unstyled. For muted Pi text, use
`emptyText: text => ctx.ui.theme.fg("muted", text)`.
Suppressed messages do not invoke it. `setTheme` replaces callbacks.
Accessors and theme callbacks must be pure and synchronous.

### Layout measurements

`measure(width)` shares the exact layout and one-width cache used by `render`.
It returns an independent metadata object with independently copied row ranges:

- `height`: total physical output lines.
- `headerHeight`: header content lines, excluding rules; zero for a hidden header.
- `frameHeight`: all remaining non-row/non-header lines: borders, separators,
  empty messages or the minimum-width notice.
- `rows`: one zero-based half-open `{ start, end }` range per logical data row,
  indexing `render(width)`; ranges exclude separator rules.
- `status`: `ready`, `too-narrow` (notice instead of rows), or `hidden` (zero width
  or no columns). A suppressed empty table is `ready` with height zero.

Thus `height === headerHeight + frameHeight + sum(end - start)`.
Measurement invokes the same pure accessors/decorators as rendering, not a
separate estimate; external content/theme changes require the same invalidation.
A different row slice can change automatic column widths and wrapping. Measure
that candidate slice rather than summing ranges from a different dataset.
The API does not allocate host space or implement paging/scrolling.

### Live Pi-theme recipe

Row-value coloring is consumer-defined: `cell` receives the original row and
column ID; the core has no task/status vocabulary or coding-agent dependency.
Keep domain values literal and choose semantic colors at render time. Use quiet,
bold-only headers, especially with `border: "none"`, to distinguish them from
data rows without competing for attention. Reserve accent+bold for the screen
title, not headers or Running statuses:

```ts
import { Table, type TableTheme } from "@local/pi-table";
import type { Theme } from "@earendil-works/pi-coding-agent";

type Task = { name: string; status: string; seconds: number };
function taskTheme(current: () => Theme): TableTheme<Task> {
  return {
    header: text => current().style(text, { bold: true }),
    cell: (text, { row, columnId }) => {
      if (columnId !== "status") return text; // Names and numbers stay neutral.
      switch (row.status) {
        case "Queued": return current().fg("muted", text);
        case "Running": return current().style(text, { bold: true });
        case "Done": return current().fg("success", text);
        default: return text;
      }
    },
    emptyText: text => current().fg("muted", text),
  };
}
// In a host callback, using your own columns and rows:
const table = new Table({ columns, rows, theme: taskTheme(() => ctx.ui.theme) });
```

The labels remain readable without color. Adapt the row predicate and column ID
to any domain value, not only statuses. Return `text` unchanged for ordinary
fields; decorate the full supplied segment, including padding and multiline
fillers, rather than replacing it with a newly formatted row value.

Capture a live accessor such as `() => ctx.ui.theme`, not a theme object or
pre-colored strings. Keep the callbacks installed: `setRows` already invalidates
for data updates, so per-tick `setTheme` is unnecessary. Forward the host wrapper's
`invalidate()` to the table (or containing `Container`) so theme replacement
clears cached ANSI; request a host redraw when you initiate external changes.
Both examples use this pattern. See `examples/task-table.ts` for the shared
status styling.

### Cache and updates

The table caches only the most recent successful render/measurement width and layout,
returning independent output/metadata copies. Changing width rebuilds output.
`setOptions`, `setRows`, `setColumns`, and `setTheme` always invalidate, even when
passed the same object references. `setOptions` validates before assigning and
invalidates once on success; a failed `setOptions` or `setColumns` leaves state
and cached output/measurement unchanged. The options object is shallow-copied;
caller-owned rows, columns and themes are retained by reference, never mutated.
External mutations to rows, columns, formatter dependencies, or the host theme require
a setter or `invalidate()` before rendering again. The host must also schedule redraw
(e.g. `requestRender()`); invalidation alone does not redraw. The renderer owns no
resources and needs no disposal hook.

## Integration examples

Build before loading the examples: their shared fixture imports `Table` through
the package's public `@local/pi-table` entry point, not `src/`.

```sh
npm run build
pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
```

- `/table-demo` shows simulated Build/Tests work, updating once per second and
  restarting every 12 seconds. Its wrapper embeds the table in a Pi `Container`.
  Row updates invalidate the table before one injected `tui.requestRender()`;
  existing theme callbacks read the current host theme.
- `/table-demo clear` stops the timer and removes the widget. Re-running the
  command replaces the previous widget; disposal and session shutdown also stop it.
- `/table-screen` inspects 24 simulated tasks in a managed overlay, fitting whole
  logical rows to the current height after reserving a caption and one key-hint line.
  Use configured page bindings (Page Up/Down by default) for previous/next pages.
  `s` cycles original order → task ascending → task descending → numeric time
  ascending → numeric time descending → original order, resetting to page one.
  The caption shows the active sort; the hint names the next sort. Full shared
  column definitions sort underlying values with `sortRows` before height paging,
  even when Time is hidden. Controls and slicing belong to the consumer.
  Close bindings receive space first; secondary hints appear only when they fit.
  At tiny sizes cancellation remains active, with resize guidance when possible.
  Use the displayed cancel bindings (Escape/Ctrl+C by
  default) to close. The host wrapper handles
  input and calls Pi's completion callback; the table owns neither input nor closing.
  Completion restores the editor and posts a notification.

Both commands require `ctx.mode === "tui"`; `hasUI` alone would also allow RPC.
Responsive layouts are the recommended starting point. Both examples use
`examples/task-table.ts`: task names are flexible (`minWidth: 8`, wrapping by
default, `expand: true`), status is seven content columns, and elapsed time is
four right-aligned content columns. Compact fields ellipsize each explicit line.
The consumer caps the **available content width** at 100 columns with
`taskViewportWidth`, keeping Status and Time near task names even on a 200-column
terminal. This reading-width policy is shared by the widget and inspection overlay,
not a global Table cap. Apply it after subtracting any panel insets; use the same
effective width for column selection, measurement/paging and rendering:

- At 80 columns and above, show Task, Status and Time.
- Below 80 (including 60), remove Time first; retain Task and Status.
- Below 40, remove Status too; at 40, task names and status remain visible.
- Below 10, even the name minimum plus padding cannot fit: the widget retains the
  minimum-width notice; inspection shows a resize/row-fit fallback and close access.
  Width zero renders nothing.

This is consumer policy, not automatic core column dropping. Use the public
`setColumns` API before rendering, and restore columns when growing again:

```ts
const table = createTaskTable(() => ctx.ui.theme);
// taskColumns returns stable column sets for these example breakpoints.
let current: readonly TableColumn<Task>[] | undefined;
const view = {
  render(availableWidth: number) {
    const width = taskViewportWidth(availableWidth);
    const next = taskColumns(width);
    if (next !== current) {
      table.setColumns(next); // Invalidates only when the column set changes.
      current = next;
    }
    return table.render(width);
  },
  invalidate: () => table.invalidate(),
};
// Mount view in the Container; update rows on table as usual.
```

The widget's `taskTableView` implements this wrapper; inspection selects the same
column sets before measuring candidate pages. Adapt
breakpoints, minima and compact-field widths to your own data; fixed widths and
minima remain authoritative for every selected column set. Hidden values remain
in the rows and return on resize; inspection's time sorting still works when
Time is hidden. Long task names wrap, including explicit multiline content,
rather than replacing useful primary information with a notice.

The fixture resolves semantic header/status colors from the current
`ctx.ui.theme` on every uncached render, rather than retaining a replaced theme object.
After external theme changes, invalidate the table and request a host redraw. Titles, key hints, lifecycle and redraws belong to the
consumer. Widget timers are stopped idempotently on removal, replacement, disposal,
session replacement and reload/shutdown. The screen creates no live resources.
The table itself still needs no disposal hook.

The inspection example demonstrates **paging, not scrolling or virtualization**.
`examples/height-paging.ts` measures each candidate page, including header/frame
costs, without splitting rows. It deliberately serves a small dataset, not large
lists. The margin-free overlay requests `taskReadingWidth` (100 columns), clamped
by Pi to the terminal width, and `maxHeight: "100%"`. Its visibility callback
supplies terminal dimensions; the shared width helper derives the same effective
width for controls, captions, paging and table rendering. Public `tui.terminal.rows`
supplies the height budget. This is not a valid
budget for ordinary custom screens or nested components. If a row cannot fit,
inspection shows a notice; if controls consume the budget, it retains the configured
close hint and a resize notice when space permits. At extreme widths text cannot all be
visible, but configured cancellation remains active. Unknown host height
produces a close/recovery notice, not a claim of bounded paging.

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

## Requirements and release

Requires Node.js **24** and Pi coding-agent/TUI **1.1.0** or newer; development
uses TypeScript **6.0.3**. An uncached render processes the whole supplied
dataset; the one-width cache is not virtualization, so do not infer a supported
row count from the demo.

The owner approved **MIT** and version **0.1.0** for release preparation while
local manual testing continues. Keep `private: true` and `@local/pi-table` for
that testing. Before public release, the owner must approve the final publishable
name and scope ownership, complete the remaining local acceptance testing, and
explicitly authorize publication.
