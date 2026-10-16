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
- **Add interaction:** [sorting](#row-sorting), [selection](#interactive-selection),
  and [height-bounded windows](#height-bounded-windows).
- **Render a tool result:** [opt-in recipe](docs/tool-result.md).

## Current rendering

A **terminal cell** is a horizontal display unit, not a table data cell or field.
**Column content width** excludes a field's padding. **Available component width**
is the space supplied by the Pi host after outer insets; it still includes the
table's own padding and borders (plus the gutter for `SelectTable`).

Columns may specify a positive safe integer column content `width` in terminal cells, excluding padding, or omit it for automatic sizing. Fixed widths exclude `minWidth`, `maxWidth`, and `grow`. Automatic columns have a positive safe integer minimum (default 1), an optional positive safe integer maximum at least that minimum, and finite nonnegative `grow` (default 1). Column IDs must be unique. Invalid constructor/setOptions/setColumns configurations throw; a failed replacement preserves the previous configuration and successful cached layout. Padding and render width must be nonnegative safe integers. Headers are shown by default; alignment defaults to left (`center` and `right` are also supported), with `padding: 1` by default. For unbordered tables, `padding` is the gap between columns only, with no outer edge padding; bordered tables apply it on each side of every cell. `padding: 0` removes this spacing. Unbordered first columns and empty messages start at column 0, or column 2 after the `SelectTable` gutter (`→ text` for a focused selection). Rows and headers support top-aligned multiline text and share literal-text normalization. Cells wrap by default using Pi word wrapping (long tokens split at grapheme boundaries); `overflow: "ellipsis"` truncates each explicit line with `...`. Explicit newlines, including blanks, are retained. In wrapping mode an indivisible glyph wider than its column becomes `?`, preserving later content. Pi wrapping may discard whitespace at wrap boundaries. CRLF/CR become LF, tabs become four spaces, and terminal sequences/controls are stripped.

Output is content-sized by default. Natural widths use the longest normalized individual header/cell line (hidden headers do not contribute). After reserving fixed widths, minima, padding and border overhead, available space is distributed proportionally toward capped natural widths, with largest-remainder ties resolved in column order. `expand: true` distributes any remaining surplus by grow weight among automatic columns, respecting caps; `grow: 0` opts out only of surplus, not natural sizing. Columns are never shrunk below their minima. When minima, fixed widths, padding and borders cannot fit, columns are dropped by finite numeric `priority` (default `0`), lower first; ties drop rightmost first. The first highest-priority column is primary and is never dropped. Visible columns keep definition order and automatically restore on growth. Only when the primary column alone cannot fit is a `Needs width N` notice rendered, ellipsized with `...` when clipped. Width zero or no columns returns no lines. With no rows, enabled headers are followed by `emptyText` (default `"No rows"`). Empty normalized text suppresses the message. Each explicit message line is ellipsized to the actual allocated table width, not the terminal width. The extension owns row order and redraw scheduling.

`table.measure(width).hiddenColumns` reports `{ id, header }` entries in definition order using the same cached layout as `render(width)`. `SelectTable.measure(width)` accounts for its two-cell gutter. Headers in this metadata are the original strings; normalize or style them as appropriate for your disclosure. Core adds no disclosure line; the extension owns its wording, styling and height. Width zero or no columns reports no responsive hiding.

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

`theme.header(text, columnId)`, `theme.cell(text, { row, rowIndex, columnId })`,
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
layout. Window changes reuse layout; row/column changes and `invalidate()` reset it. `setTheme` refreshes styling. `setOptions` validates before
assigning; a failed `setOptions` or `setColumns` leaves state and cached layout
unchanged. The options and window are shallow-copied;
caller-owned rows, columns and themes are retained by reference, never mutated.
External mutations to rows, columns, value-accessor dependencies, or the Pi host theme require
a setter or `invalidate()` before rendering again. The extension must also request redraw
(e.g. `requestRender()`); invalidation alone does not redraw. The renderer owns no
resources and needs no disposal hook.

## API reference

`new Table<Row>(options: TableOptions<Row>)` requires `columns` and `rows`.
Optional settings are `border`, `showHeader`, `showRowSeparators`, `padding`,
`expand`, `emptyText`, `window` and `theme`; see [rendering](#current-rendering)
and [selection](#interactive-selection) for defaults and constraints.
`render(width: number): string[]`, `getWindow(width: number): TableWindowInfo`
and `invalidate(): void` retain their binding
when passed to a component wrapper. `setRows(readonly Row[])`,
`setColumns(readonly TableColumn<Row>[])` and `setTheme(TableTheme<Row>)` return
`void`. `setOptions(options: TableOptions<Row>): void` replaces the entire
configuration, not a partial patch: `columns` and `rows` are required, omitted
optional settings reset to their defaults, and omitting `theme` removes styling.
Use the convenience setters to change only rows, columns, theme or window.
`setWindow(window: TableWindow | undefined): void` replaces or removes the window;
see [height-bounded windows](#height-bounded-windows). There is no
disposal or input API.

The entry point exports `Table`, `SelectTable`, `sortRows`, and the types `CellValue`, `Alignment`,
`CellOverflow`, `BorderStyle`, `CellContext<Row>`, `TableColumn<Row>`,
`TableOptions<Row>`, `TableTheme<Row>`, `TableWindow`, `TableWindowInfo`,
`SortDirection`, `RowSortOptions`, `SelectTableOptions<Row>` and `SelectTableNavigationState`.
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
state, sort input, and redraw requests; the helper mutates neither rows nor
columns (comparators must also avoid mutation).

## Interactive selection

`SelectTable<Row>` composes the display-only `Table` into a selector for custom
screens. Pass `maxVisible` (a positive row count), `getRowId`, and a pi-tui
`SelectListTheme`, alongside normal columns, rows and optional `TableTheme`:

```ts
import { SelectTable } from "@local/pi-table";
import { getSelectListTheme } from "@earendil-works/pi-coding-agent";

const picker = new SelectTable({
  columns,
  rows,
  getRowId: row => row.id,
  maxVisible: 5,
  selectTheme: getSelectListTheme(),
  onSelect: row => done(row),
  onCancel: () => done(undefined),
});
// Return picker from ctx.ui.custom, or wrap it to add screen-owned hints.
```

The first row is selected on construction (nothing when empty). Up/down wrap,
page keys move by `maxVisible` and clamp at the ends. Input uses pi-tui's global
`getKeybindings()` for `tui.select.up/down/pageUp/pageDown/confirm/cancel`.
Confirm calls `onSelect(row)` synchronously; cancel calls `onCancel()`, even
when empty. Callbacks can also be assigned as properties, like `SelectList`.
No callback closes the component automatically: the screen owns completion.
There is no action runner, async lifecycle or mouse handler.

IDs must be unique nonempty strings. `setRows(rows)` snapshots order/IDs and
retains row references, preserving the selected ID across replacement and sorting.
When the ID disappears, selection moves to the row at its old visible position,
or the last remaining row. Empty results select nothing; repopulation selects first.
`setFilter(predicate | undefined)` filters the full row set; clearing it restores
rows, not a previously hidden selection. A surviving selected ID stays selected.
Failed ID accessors or predicates leave the current state intact.

`getSelected(): Row | null` returns the selected domain row; `select(id)` selects
a visible ID and ignores unknown/filtered-out IDs. No screen-side indices are needed.
`onSelectionChange(row | null)` runs after navigation or reconciliation changes
the selected ID or row reference, not for sorting the same row to a new position.
Construction emits no event. Callbacks are synchronous after commit; exceptions
propagate without rollback. Replace rows and call `setRows` for observable updates.

Cells and headers are normalized, flattened to one trimmed line, and ellipsized.
Scrolling keeps selection visible and sizes columns from all filtered rows, not
just the window. `maxVisible` counts data rows, excluding headers, borders and
the `(n/total)` position line (shown only when rows exceed the limit).
There is no terminal-height fitting, row separator option or wrapped-row mode.
Choose a row count that fits the screen/overlay; full values can be revealed by
the screen on demand. `setColumns`, `setTheme(tableTheme, selectTheme?)` and
`invalidate()` support resize and live themes.

The two-cell selection gutter belongs only to `SelectTable`.
`SelectListTheme.selectedPrefix` styles its focused arrow,
`selectedText` styles the selected table line, `scrollInfo` styles position,
and `noMatch` styles empty text. Ordinary cells/headers retain `TableTheme`.
Set `focused = false` to show a quiet selection marker and ignore input.

The component renders no hints. `getNavigationState()` exposes `canMoveUp`,
`canMoveDown` (both true at either end when wrapping can change the row),
`canPageUp`, `canPageDown`, `canConfirm`, and `hasMoreRows`.
Movement/confirmation flags are false while unfocused; empty results cannot
confirm. Page flags indicate whether the clamped page action changes selection.
Use these with coding-agent's `keyHint`/`rawKeyHint` and the same global
keybinding registry. The screen owns text input, sort shortcuts, hints,
redraw scheduling and deciding when to finish.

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
- `/table-screen` chooses one of 24 tasks with a fixed-height `SelectTable`.
  Configured up/down wrap, page keys scroll, confirm chooses and cancel dismisses.
  A screen-owned sort shortcut preserves the selected ID across reordered rows.
  Hints use the same configured bindings as input and appear only for effective actions.
  Pi owns completion, disposal and editor-focus restoration.

See [the opt-in tool-result recipe](docs/tool-result.md) for a collapsed summary,
bounded responsive Table preview and full-value detail dialog using Pi’s shipped
`todo` example. Library imports register nothing.

Both commands require `ctx.mode === "tui"`; `hasUI` alone would also allow RPC.
Shared `examples/task-table.ts` columns prioritize Task, then Status, then Time.
Core omits Time and then Status when their configured minima cannot fit, including
padding and the picker gutter. Hidden-column notices use `measure(width)` and
belong to the screen; widening restores omitted fields. The extension caps
reading width at 100 terminal cells, not the library.

The widget wraps full task names; the picker flattens and ellipsizes them.
Picker widths are measured from the full filtered row set, not just visible rows.
Choose a fixed `maxVisible` appropriate to the screen; no terminal-height fitting
or overlay-height slicing recovery is built into the component.
Selection and paging require no extension-side index arithmetic.
The shared task theme reads `ctx.ui.theme` on uncached renders; forward
`invalidate()` and request redraws after external theme changes.
The screen creates no live resources; widget timers stop on replacement,
removal, disposal and session shutdown.

## Design principles

- **Composable:** use Pi's component interfaces, not a second UI framework.
- **Separated responsibilities:** `Table` is display-only; `SelectTable` owns single-row identity, filtering and navigation. Screens own hints, fetching, ordering, redraws and lifecycle.
- **Literal text:** data is text, not markup or terminal commands; styling is explicit.
- **Small API:** declarative columns and bulk row updates, not competing index systems.
- **Safe to import:** no command registration, background tasks or UI side effects.

Editing, multiselect, owned text input, sort controls, mouse handling,
virtualization and automatic chat/tool integration remain outside library scope.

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
