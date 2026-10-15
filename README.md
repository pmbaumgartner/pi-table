# Pi Table

A small, composable TypeScript table component for Pi extension interfaces.

The goal is to make structured data easy to display in status widgets, inspection screens, and other extension-owned panels—without asking each extension author to manage terminal geometry or escape sequences.

The display component implements sizing, wrapping/ellipsis, borders, styling
callbacks and cached updates. The API remains provisional until release approval.
The package is private: `@local/pi-table` **0.1.0**, licensed under
[MIT](LICENSE). The owner approved this version and license for continued local
manual testing; the package name is retained for testing, not approved for a
public release. Publication is not authorized.

## Quick start

Define columns, render at the available width, and replace rows when data changes:

```ts
import { Table } from "@local/pi-table";

type Task = { name: string; seconds: number };
const table = new Table<Task>({
  columns: [
    { id: "name", header: "Task", value: task => task.name },
    { id: "time", header: "Time", value: task => task.seconds, align: "right" },
  ],
  rows: [{ name: "Build", seconds: 3 }],
});

const lines = table.render(80);
table.setRows([{ name: "Build", seconds: 4 }]);
// In an extension update handler, request a redraw after changing rows:
// tui.requestRender();
```

The table is a Pi component: mount it in your extension's container or return it from
a component factory. It handles terminal widths and literal text; the extension owns
input, actions, and redraw scheduling. Here, “extension” means the code integrating
Table; “Pi host” means the surrounding runtime and UI.

- **Mount a table:** [widget and screen examples](#integration-examples).
- **Size and style it:** [rendering](#current-rendering), [borders](#borders-and-separators),
  and [live Pi themes](#live-pi-theme-recipe).
- **Update configuration:** [API reference](#api-reference) and [cache/invalidation](#cache-and-updates).
- **Add interaction:** [sorting](#row-sorting), [selection](#row-selection-and-caller-owned-actions),
  and [height-bounded windows](#height-bounded-windows).
- **Render a tool result:** [opt-in recipe](docs/tool-result.md).

## Current rendering

A **terminal cell** is a horizontal display unit, not a table data cell or field.
**Column content width** excludes a field's padding. **Available component width**
is the space supplied by the Pi host after outer insets; it still includes the
table's own padding, borders and selection gutter.

Columns may specify a positive safe integer column content `width` in terminal cells, excluding padding, or omit it for automatic sizing. Fixed widths exclude `minWidth`, `maxWidth`, and `grow`. Automatic columns have a positive safe integer minimum (default 1), an optional positive safe integer maximum at least that minimum, and finite nonnegative `grow` (default 1). Column IDs must be unique. Invalid constructor/setOptions/setColumns configurations throw; a failed replacement preserves the previous configuration and successful cached layout. Padding and render width must be nonnegative safe integers. Headers are shown by default; alignment defaults to left (`center` and `right` are also supported), with one space of horizontal padding per side (`padding: 0` removes it). Rows and headers support top-aligned multiline text and share literal-text normalization. Cells wrap by default using Pi word wrapping (long tokens split at grapheme boundaries); `overflow: "ellipsis"` truncates each explicit line with `...`. Explicit newlines, including blanks, are retained. In wrapping mode an indivisible glyph wider than its column becomes `?`, preserving later content. Pi wrapping may discard whitespace at wrap boundaries. CRLF/CR become LF, tabs become four spaces, and terminal sequences/controls are stripped.

Output is content-sized by default. Natural widths use the longest normalized individual header/cell line (hidden headers do not contribute). After reserving fixed widths, minima, padding and border overhead, available space is distributed proportionally toward capped natural widths, with largest-remainder ties resolved in column order. `expand: true` distributes any remaining surplus by grow weight among automatic columns, respecting caps; `grow: 0` opts out only of surplus, not natural sizing. Columns are never dropped or shrunk below their minima. If fixed widths, minima, padding and borders cannot fit, a `Needs width N` notice, ellipsized with `...` when clipped, is rendered instead. Width zero or no columns returns no lines. With no rows, enabled headers are followed by `emptyText` (default `"No rows"`). Empty normalized text suppresses the message. Each explicit message line is ellipsized to the actual allocated table width, not the terminal width. The extension owns row order and redraw scheduling.

Cells, empty messages and clipped minimum-width notices use Pi's default `...`,
consistent with extension captions, hints and footer text. When the available
width is smaller than the marker, Pi clips it to fit.

As a final safety bound, assembled lines are clipped at grapheme boundaries if
joining unusual combining clusters to padding or neighboring cells increases
their visible width beyond the supplied render width.
These exceptional lines are rendered without styling so clipping cannot discard
a styling callback’s closing codes; normal styled rows retain their colors.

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

`border` defaults to `"none"` (the original unframed output). `"square"` uses
Unicode square corners, `"rounded"` uses rounded outer corners with the same
single-line grid, and `"ascii"` uses `+`, `-`, and `|`. Borders reserve one
terminal cell per edge/junction (number of columns plus one). A bordered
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

### Styling callbacks

`theme.header(text, columnId)`, `theme.cell(text, { row, rowIndex, columnId, selected, selectionFocused })`,
`theme.emptyText(text)` and `theme.border(text)` are trusted synchronous,
side-effect-free terminal styling (SGR) callbacks. SGR (Select Graphic Rendition)
codes set terminal attributes such as color and bold.
They must preserve visible text and width and must not emit terminal actions.
Layout and sanitization happen first; header/body callbacks receive the full
aligned, padded physical segment, including multiline filler blanks. Styling callbacks
must close their own attributes (for example, Pi helpers use `39m`
for foreground and `22m` for bold). The table adds no full SGR resets, preserving
backgrounds inherited from a parent `Box`; avoid `0m` in styling callbacks when inheriting
parent styling.
Identity callbacks retain plain output. `emptyText` receives each normalized,
ellipsized physical message line, including explicit blanks and bordered interior
filler (but no border glyphs). It has no row context and uses the same styling callback contract;
without it messages remain unstyled. For muted Pi text, use
`emptyText: text => ctx.ui.theme.fg("muted", text)`.
Suppressed messages do not invoke it. `setTheme` replaces callbacks.
Value accessors and styling callbacks must be pure and synchronous.

### Height-bounded windows

Supply the full ordered dataset in `rows`. Optional `window: { offset, maxHeight,
keepVisible? }` limits rendering to complete logical rows without changing column
widths or wrapping: layout is measured from the entire dataset. `offset` is a
zero-based row index; `maxHeight` is a nonnegative whole-table line budget,
including headers, borders and separators. `keepVisible` is an optional zero-based
target row index: the window scrolls minimally to include that entire row. If the
target cannot fit, the row range is empty rather than showing a partial row.
All three values must be nonnegative safe integers. Offsets past the dataset clamp
to its last row (zero when empty); out-of-range targets are ignored. Retain the
returned `start` as the next `offset` to preserve scroll position between moves.

```ts
table.setWindow({ offset: 0, maxHeight: 12, keepVisible: selectedIndex });
const visible = table.getWindow(80);
const lines = table.render(80);
// visible.start <= rowIndex && rowIndex < visible.end means the row is visible.
table.setWindow(undefined); // Restore unbounded rendering.
```

`getWindow(width): TableWindowInfo` returns `{ start, end, total, status }`.
`start` and `end` are half-open indices into the supplied dataset, `total` is its
row count, and the range is empty when no complete row fits. `status` is `ready`,
`too-narrow` (minimum column widths cannot fit), or `hidden` (zero width or no
columns). The table does not allocate space in the Pi host: the extension supplies
the height budget, handles input and requests redraws.

### Live Pi-theme recipe

Row-value coloring is extension-defined: `cell` receives the original row and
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
        case "Queued":
          return current().fg("muted", text);
        case "Running":
          return current().style(text, { bold: true });
        case "Done":
          return current().fg("success", text);
        default:
          return text;
      }
    },
    emptyText: text => current().fg("muted", text),
  };
}
// In a extension callback, using your own columns and rows:
const table = new Table({ columns, rows, theme: taskTheme(() => ctx.ui.theme) });
```

The labels remain readable without color. Adapt the row predicate and column ID
to any domain value, not only statuses. Return `text` unchanged for ordinary
fields; style the full supplied segment, including padding and multiline
fillers, rather than replacing it with a newly formatted row value.

Capture a live accessor such as `() => ctx.ui.theme`, not a theme object or
pre-colored strings. Keep the callbacks installed: `setRows` already invalidates
for data updates, so per-tick `setTheme` is unnecessary. Forward the extension wrapper's
`invalidate()` to the table (or containing `Container`) so theme replacement
clears cached ANSI; request a Pi host redraw when you initiate external changes.
Both examples use this pattern. See `examples/task-table.ts` for the shared
status styling.

### Cache and updates

The table caches the most recent width's layout across the full dataset,
returning independent output and window-info objects. Changing width rebuilds
layout. Window and selection changes reuse layout (adding or removing the
selection gutter changes sizing); row/column changes and `invalidate()` reset it. `setTheme` refreshes styling. `setOptions` validates before
assigning; a failed `setOptions` or `setColumns` leaves state and cached layout
unchanged. The options, window and selection presentation are shallow-copied;
caller-owned rows, columns and themes are retained by reference, never mutated.
External mutations to rows, columns, value-accessor dependencies, or the Pi host theme require
a setter or `invalidate()` before rendering again. The extension must also request redraw
(e.g. `requestRender()`); invalidation alone does not redraw. The renderer owns no
resources and needs no disposal hook.

## API reference

`new Table<Row>(options: TableOptions<Row>)` requires `columns` and `rows`.
Optional settings are `border`, `showHeader`, `showRowSeparators`, `padding`,
`expand`, `emptyText`, `window`, `selection` and `theme`; see [rendering](#current-rendering)
and [selection](#row-selection-and-caller-owned-actions) for defaults and constraints.
`render(width: number): string[]`, `getWindow(width: number): TableWindowInfo`
and `invalidate(): void` retain their binding
when passed to a component wrapper. `setRows(readonly Row[])`,
`setColumns(readonly TableColumn<Row>[])` and `setTheme(TableTheme<Row>)` return
`void`. `setOptions(options: TableOptions<Row>): void` replaces the entire
configuration, not a partial patch: `columns` and `rows` are required, omitted
optional settings reset to their defaults, and omitting `theme` removes styling.
Use the convenience setters to change only rows, columns, theme, selection or window.
`setWindow(window: TableWindow | undefined): void` replaces or removes the window;
see [height-bounded windows](#height-bounded-windows). There is no
disposal or input API.

The entry point exports `Table`, `sortRows`, `RowSelectionController`, and the types `CellValue`, `Alignment`,
`CellOverflow`, `BorderStyle`, `CellContext<Row>`, `TableColumn<Row>`,
`TableOptions<Row>`, `TableTheme<Row>`, `TableWindow`, `TableWindowInfo`,
`SortDirection`, `RowSortOptions`, `SelectedRow<Row>`, `RowSelectionChange<Row>`,
`RowSelectionOptions<Row>`, `TableSelectionPresentation` and `SelectionMarkerContext<Row>`.
Accessors return literal strings,
numbers, booleans, `null` or `undefined`: `0` and `false` remain visible, while
nullish values become empty cells. Importing the library registers no commands
and starts no timers; only the explicitly loaded examples do so.

```ts
table.setWindow({ offset: 0, maxHeight: 12 });
const visible = table.getWindow(80); // Dataset range at this width.
table.setColumns(columns);
table.setTheme(theme); // Pass {} to remove styling callbacks.
table.setOptions({ columns, rows: [] }); // Full replacement: defaults, no theme.
table.invalidate(); // Required after external dependency mutations.
```

The update examples assume your own `table`, `columns`, and `theme` values.
After batching extension-initiated changes, request a redraw with `tui.requestRender()`.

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
  {
    id: "time",
    header: "Time",
    value: row => `${row.seconds}s`,
    compare: (a, b) => a.seconds - b.seconds,
  },
];
// Sort the entire dataset before supplying it to the table.
const ordered = sortRows(rows, definitions, {
  columnId: "time",
  direction: "descending",
});
table.setRows(ordered);
```

Keep full sorting definitions separately from any responsive display subset so
hidden columns remain sortable. Unknown IDs throw `Error` with
`Unknown sort column ID: "<id>"`; columns without `compare` throw `Error` with
`Sort column "<id>" has no comparator`, even for empty input. Extensions own sort
state, input, window navigation, and redraw requests; the helper mutates neither rows nor
columns (comparators must also avoid mutation).

## Row selection and caller-owned actions

`RowSelectionController<Row>` is the selection controller: it owns identity over the
**entire current ordered/filtered dataset**. `TableSelectionPresentation` supplies
only the visual selection for the table's dataset. `Table` renders its window. Extensions own input, focus, navigation,
actions and lifecycle. Neither object dispatches actions or schedules redraws.

```ts
import { RowSelectionController } from "@local/pi-table";
const selection = new RowSelectionController({ rows, getRowId: row => row.id });
selection.first(); // Construction is unselected; deliberate picker entry.
selection.move("next"); // "previous" also supported; clamps at endpoints.
selection.last();
selection.select(null); // Clear; select(id) requires a current ID.
selection.setRows(ordered); // Preserve identity across sorting/replacement.
const selected = selection.getSelected(); // Fresh { id, row, rowIndex } or null.
// Extension confirm handler: capture once, then check current eligibility.
if (selected && focused && visible && canChoose(selected.row)) {
  choose(selected.row); // Direct synchronous dispatch belongs to the extension.
}
```

IDs must be unique nonempty strings, independent of sorted position. A pure
synchronous `getRowId` snapshots IDs/order on construction and replacement;
original row references are retained. Invalid IDs, duplicates or accessor failures
leave existing rows and selection intact. Unknown `select(id)` throws without changing state.
Removing the selected ID clears it; returning IDs and empty-to-populated updates
never silently select. From no selection, next chooses first and previous last;
empty navigation is a no-op.

Optional `onSelectionChange({ previous, current, reason })` runs synchronously after
commit only when selected ID, row reference or dataset row index changes. Reasons are
`navigation`, `programmatic`, `rows`. Descriptors are fresh snapshots; rows are not
deep-cloned. Replace row objects and call `setRows` for observable updates;
in-place mutation alone emits nothing. Callback exceptions propagate without rollback.
Callbacks must not synchronously mutate the same controller.

`TableSelectionPresentation` is `{ rowIndex: number | null, focused: boolean }`:
`table.setSelection({ rowIndex: selected?.rowIndex ?? null, focused })` uses a
zero-based index into the full dataset supplied to the table, not an index relative
to the visible window. `SelectedRow.rowIndex`, `TableSelectionPresentation.rowIndex`,
`CellContext.rowIndex` and `SelectionMarkerContext.rowIndex` share that coordinate
system when the controller and table receive the same ordered rows.
Providing selection, even null/out-of-range, reserves two terminal cells outside
the left edge. Omission or `setSelection(undefined)` removes the gutter;
full-replacement `setOptions` omission also removes it. Accepted presentation is
copied; indices must be nonnegative safe integers or null. Invalid setters preserve
configuration/cache. Selection setters refresh presentation without rebuilding layout and never emit events.

Focused/unfocused first-line markers are `→ `/`• ` (`> `/`* ` for ASCII borders).
Headers, continuation lines and unselected rows reserve blank gutter space.
Cell callbacks receive `selected` and `selectionFocused` on every physical segment,
including filler blanks. `theme.selectionMarker(text, { row, rowIndex, focused })`
receives a table row index and follows the same pure, width-preserving, self-closing SGR
contract as other styling callbacks. Style the identifying cell/marker in live accent
when focused and the unfocused marker quietly; plain markers still work without color.

On data/order changes, reconcile the controller and supply the full ordered rows
to the table. Set selection with its dataset index and update the window's
`keepVisible` target on navigation. Geometry changes recompute the visible range
at the new width and height budget. Window/selection-only changes reuse layout.
Batch updates and request one redraw, including row updates that emit no selection
event. Rendering should return prepared output without domain mutations or I/O.
Empty datasets have no confirm action. A selected row that cannot fit keeps its
identity but cannot be activated until visible; use `getWindow(width)` to check.

### Optional async extension recipe

V1's picker is synchronous. For an optional async action, capture row/ID before
awaiting, check current eligibility/permissions and set pending synchronously:

```ts
const target = selection.getSelected();
if (!target || pending || closed || !canRun(target.row)) return;
pending = true;
const version = viewVersion;
try {
  const result = await run(target.row, target.id);
  if (!closed && version === viewVersion) showSuccess(result);
} catch (error) {
  if (!closed && version === viewVersion) showError(error);
} finally {
  if (!closed && version === viewVersion) pending = false;
}
```

The extension decides navigation while pending, cancellation support, progress/error
surfaces, and whether success closes the UI. If replacing the view increments
`viewVersion`, initialize that view's pending state before accepting another action. Dismissal is not rollback: abort only
operations supporting abort. Async previews likewise catch their own errors and
ignore stale/closed-view results. No action runner, pending lifecycle or error
subsystem belongs to the library.

## Integration examples

The local tarball includes `docs/` and `examples/`, including the shared example
support files. Examples import the public `@local/pi-table` entry point, not
`src/`. They require Pi coding-agent/TUI 1.1.0 or newer; the coding agent is not
installed as a dependency of this library.

From a repository checkout, install development dependencies and build first:

```sh
npm ci
npm run build
pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
```

From a consumer project with the local tarball already installed in
`node_modules/@local/pi-table`, no build is needed. Install Pi locally if needed,
then load the bundled examples from that project root:

```sh
npm install --save-dev @earendil-works/pi-coding-agent@1.1.0
npx pi --extension ./node_modules/@local/pi-table/examples/widget.ts \
  --extension ./node_modules/@local/pi-table/examples/custom-screen.ts
```

Use equivalent absolute paths for other installation layouts. These commands
opt into example commands and lifecycle behavior; importing the library does not.

- `/table-demo` shows simulated Build/Tests work, updating once per second and
  restarting every 12 seconds. Its wrapper embeds the table in a Pi `Container`.
  Row updates invalidate the table before one injected `tui.requestRender()`;
  existing styling callbacks read the current Pi host theme.
- `/table-demo clear` stops the timer and removes the widget. Re-running the
  command replaces the previous widget; disposal and session shutdown also stop it.
- `/table-screen` chooses one of 24 tasks in a focused managed overlay. Configured
  `tui.select.up/down` move by logical row, scrolling the window and clamping at endpoints. Configured confirm
  chooses the visible, eligible task; cancel dismisses without choosing. Movement
  never dispatches. Choosing posts a task-result notification; cancellation closes silently.
  Every opening starts fresh. `s` cycles original order → task ascending → task
  descending → numeric time ascending → numeric time descending → original order,
  preserving selected ID. The position caption shows `selectedIndex + 1 / total`. Configured select actions take precedence over `s`.
  Sorting uses full definitions even when Time is hidden. Close and choose hints
  take priority over secondary metadata. Tiny layouts retain close/navigation and
  resize recovery, but hidden or non-fitting targets cannot be activated.
  Pi owns completion, disposal and editor-focus restoration.

See [the opt-in tool-result recipe](docs/tool-result.md) for a collapsed summary,
bounded responsive Table preview and full-value detail dialog using Pi’s shipped
`todo` example. The recipe includes separate checkout and installed-tarball
loading commands; library imports register nothing.

Both commands require `ctx.mode === "tui"`; `hasUI` alone would also allow RPC.
Responsive layouts are the recommended starting point. Both examples use
`examples/task-table.ts`: task names are flexible (`minWidth: 8`, wrapping by
default, `expand: true`). Status has a column content width of seven terminal cells;
elapsed time has four, right-aligned. Compact fields ellipsize each explicit line.
The extension caps the **available component width** at 100 terminal cells with
`taskViewportWidth`, keeping Status and Time near task names even on a terminal
200 cells wide. This reading-width policy is shared by the widget and inspection overlay,
not a global Table cap. Apply it after subtracting any panel insets; use the same
effective width for column selection, window queries and rendering:

- At an available component width of 48 terminal cells and above (including 60 and 80), show Task, Status and Time.
- Below 48, remove Time first; retain Task and Status down to 40.
- Below 40, remove Status too; at 40, task names and status remain visible.
- Below an available component width of 10 terminal cells (12 with the picker gutter), the name minimum plus padding cannot fit: the widget retains the
  minimum-width notice; inspection shows a resize/row-fit fallback and close access.
  Width zero renders nothing.

These unbordered column layouts reserve 17/11/2 terminal cells for fixed fields and padding,
plus two terminal cells for the picker gutter. At the 48/40 boundaries, names retain at least
29/27 terminal cells in the picker (31/29 in the widget), enough for ordinary task phrases
and readable wrapping of long/multiline names. Name-only aims for 27 terminal cells too;
when available component width falls below 31 terminal cells in the picker or 29 in
the widget, this is a degraded view, not a new minimum-width guarantee. The core eight-terminal-cell name minimum remains the final fallback.
The picker subtracts four terminal cells for horizontal Pi host margins before applying these
thresholds; the widget uses its supplied component width. Neither subtracts the
gutter twice. Borders are not used by these tables.

This is extension policy, not automatic core column dropping. Use the public
`setColumns` API before rendering, and restore columns when growing again:

```ts
const table = createTaskTable(() => ctx.ui.theme);
// taskColumnLayout returns stable { columns, hiddenLabels } column layouts.
let current: ReturnType<typeof taskColumnLayout> | undefined;
const view = {
  render(availableWidth: number) {
    const width = taskViewportWidth(availableWidth);
    const next = taskColumnLayout(width);
    if (next !== current) {
      table.setColumns(next.columns); // Invalidates only when the column layout changes.
      current = next;
    }
    const lines = table.render(width);
    const notice = hiddenColumnNotice(next.hiddenLabels); // examples/hidden-columns.ts
    if (notice && width > 0) lines.push(truncateToWidth(ctx.ui.theme.fg("muted", notice), width));
    return lines;
  },
  invalidate: () => table.invalidate(),
};
// Mount view in the Container; update rows on table as usual.
```

The widget's `taskTableView` implements this wrapper; inspection applies the same
selected column layout to its single table at the same effective width.
Each column layout pairs stable `columns` with `hiddenLabels`: `[]` at full width,
`["Time"]` below 48, and `["Status", "Time"]` below 40. Extensions can use this
metadata for the hidden-column notice without duplicating breakpoint decisions. Both show a muted,
extension-owned line outside the Table: `Hidden: Time · widen to show`, or
`Hidden: Status · Time · widen to show`. No hidden fields means no notice;
shrinking/growing updates columns and notice together. Notices truncate to the
available width, so tiny layouts cannot show every label; widening restores them.
Keep column layouts and
column arrays outside render so same-layout updates do not reinstall columns.
This is an example-local recipe, not a public core API or breakpoint framework.
Adapt
breakpoints, minima and compact-field widths to your own data; fixed widths and
minima remain authoritative for every selected column set. Hidden values remain
in the rows and return on resize; inspection's time sorting still works when
Time is hidden. Long task names wrap, including explicit multiline content,
rather than replacing useful primary information with a notice.

The shared task-table example resolves semantic header/status colors from the current
`ctx.ui.theme` on every uncached render, rather than retaining a replaced theme object.
After external theme changes, invalidate the table and request a Pi host redraw. Titles, key hints, lifecycle and redraws belong to the
extension. Widget timers are stopped idempotently on removal, replacement, disposal,
session replacement and reload/shutdown. The screen creates no live resources.
The table itself still needs no disposal hook.

The inspection example supplies the full ordered dataset to one table and scrolls
with `setWindow`, without a probe table or candidate-page fitting. Column widths
and wrapped row heights remain based on all rows. This is windowed rendering,
not virtualization. The centered overlay requests `taskReadingWidth` (an available
component width of 100 terminal cells), `maxHeight: "100%"`, top/bottom margins of
one and left/right margins of two. Pi clamps it to the remaining terminal space.
Two native DynamicBorder boundaries, a caption and one hint line consume four
screen-overhead lines, accounted for by `screenOverheadHeight`; no nested box is
added. Subtract margins before deriving the shared effective width for controls,
captions and table rendering. Public `tui.terminal.rows` minus vertical margins,
screen overhead and the hidden-column notice line (when shown) supplies the table's
whole-table `maxHeight` budget. Do not subtract Table headers, borders or separators
again; Table accounts for these, and reserves its own selection gutter.

The hidden-column notice is suppressed when there is not room for it plus screen
overhead and a body/fallback line; close controls take priority and the notice
returns with space. This is not a valid budget for ordinary custom screens or
nested components. If a selected row cannot fit, inspection shows a notice; if
controls consume the budget, it retains the configured close hint and a resize
notice when space permits. At extreme widths text cannot all be visible, but
configured cancellation remains active. Unknown Pi host height produces a
close/recovery notice, not a claim of bounded output.

## Design principles

- **Composable:** use Pi's public component interfaces rather than introduce another UI framework.
- **Display-focused:** the table owns presentation; the extension owns fetching, ordering, input, scrolling, redraw scheduling, and lifecycle.
- **Literal text:** treat data as text, not markup or terminal commands; keep styling explicit.
- **Small API:** favor declarative columns and bulk row updates over multiple competing state models.
- **Safe to import:** no automatic command registration, background tasks, or UI side effects.

Single-row identity and opt-in presentation are supported. Editing, multiselect,
built-in filtering, sorting controls, virtualization and automatic chat/tool integration
remain outside library scope.

## Development

Use Node.js 24 and npm:

```sh
npm ci
npm run check
npm pack --dry-run
```

`npm run check` is the local and CI gate: formatting, linting, strict TypeScript
checking (including examples and compile-time API tests), and the built-in Node.js test runner. ESLint uses
the TypeScript-aware recommended rules for source and examples, and recommended
JavaScript rules for tests, benchmarks, and tooling. Linting builds first because
examples import the package's generated declarations.

- `npm run lint` checks code quality; `npm run lint:fix` applies automatic fixes.
- `npm run format` formats code, JSON, Markdown, and YAML with Prettier.
- `npm run format:check` checks formatting without changing files.
- `npm run typecheck`, `npm test`, and `npm run build` remain available separately.

Use the ESLint and Prettier integrations in your editor, with the project's
locally installed versions. Generated output, coverage, and dependencies are
excluded; the npm-generated lockfile is not reformatted. Prettier handles style
separately from ESLint, with `eslint-config-prettier` preventing conflicting rules.
No Git hooks are required; CI enforces the same checks.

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
