# Pi Table

Composable TypeScript tables and single-row pickers for Pi extension UIs.
Requires Node.js **24** and Pi coding-agent/TUI **1.5.0** or newer. [MIT](LICENSE).

## Quick start

From a checkout, install dependencies and build:

```sh
npm ci
npm run build
pi --extension ./examples/widget.ts --extension ./examples/custom-screen.ts
```

Run `/table-demo` for a live widget (`/table-demo clear` removes it), or
`/table-screen` for a task picker. These bundled examples also demonstrate sorting,
live updates and responsive hidden-column notices.

For an extension project, install the library from npm:

```sh
npm install @pmbaumgartner/pi-table
npm install --save-dev @earendil-works/pi-coding-agent@1.5.0
```

Save either complete extension below in that project and load it with
`npx pi --extension ./widget.ts` or `npx pi --extension ./picker.ts`.
This is a library for extension authors, not a standalone Pi extension. Use
`npm install`, not `pi install`: library imports register no commands and start
no background work.

## Widget example

Save as `widget.ts`. Run `/tasks` to mount the table above the editor.

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Table } from "@pmbaumgartner/pi-table";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("tasks", {
    description: "Show task status",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;
      ctx.ui.setWidget("tasks", _tui => {
        const table = new Table({
          columns: [
            { id: "name", header: "Task", value: row => row.name, priority: 1 },
            { id: "seconds", header: "Time", value: row => row.seconds, align: "right" },
          ],
          rows: [{ name: "Build", seconds: 3 }],
          theme: {
            header: text => ctx.ui.theme.style(text, { bold: true }),
            border: text => ctx.ui.theme.fg("border", text),
          },
        });
        // In your data-update handler:
        // table.setRows([{ name: "Build", seconds: 4 }]);
        // _tui.requestRender();
        return {
          render: table.render,
          invalidate: table.invalidate,
        };
      });
    },
  });
}
```

Remove it with `ctx.ui.setWidget("tasks", undefined)`. Forward `invalidate()`
through wrappers so host theme changes refresh cached styling. After external
data changes, use a setter and request a redraw with `tui.requestRender()`.
Extensions own fetching, timers and their cleanup; the table needs no disposal.

## Picker example

Save as `picker.ts`. Run `/pick-task`; configured selection keys navigate,
confirm chooses a row, and cancel dismisses the screen.

```ts
import { getSelectListTheme, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { SelectTable } from "@pmbaumgartner/pi-table";

type Task = { id: string; name: string };

export default function (pi: ExtensionAPI) {
  pi.registerCommand("pick-task", {
    description: "Choose a task",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;
      const chosen = await ctx.ui.custom<Task | undefined>(
        (tui, _theme, keys, done) => {
          const tableTheme = {
            header: (text: string) => ctx.ui.theme.style(text, { bold: true }),
            border: (text: string) => ctx.ui.theme.fg("border", text),
          };
          const picker = new SelectTable<Task>({
            columns: [{ id: "name", header: "Task", value: row => row.name }],
            rows: [
              { id: "build", name: "Build" },
              { id: "test", name: "Tests" },
            ],
            getRowId: row => row.id,
            maxHeight: 7,
            theme: tableTheme,
            selectTheme: getSelectListTheme(),
            keybindings: keys,
            onSelect: row => done(row),
            onCancel: () => done(undefined),
          });
          return {
            capturesViewportInput: picker.capturesViewportInput,
            get focused() {
              return picker.focused;
            },
            set focused(value: boolean) {
              picker.focused = value;
            },
            handleMouse: picker.handleMouse,
            render: width => picker.render(width),
            handleInput: data => {
              picker.handleInput(data);
              tui.requestRender();
            },
            invalidate: () => {
              picker.setTheme(tableTheme, getSelectListTheme());
              picker.invalidate();
            },
          };
        },
        { blocked: { kind: "question", message: "Choose a task" } },
      );
      if (chosen) ctx.ui.notify(`Chose ${chosen.name}`, "info");
    },
  });
}
```

`Table` and `SelectTable` support extracting or directly forwarding `render`,
`measure` and `invalidate`; `SelectTable.handleInput` and `handleMouse` are also bound
to their instance.
For example, `{ render: picker.render, invalidate: picker.invalidate }` needs no
arrow wrappers. Call setters and other state-management methods on the instance.
Keep wrappers when adding host behavior, as above: forwarding callbacks does not
schedule redraws or refresh themes automatically. Inline interactions awaiting an answer
pass `blocked: { kind: "question", message: "Choose a task" }` to `ctx.ui.custom()`
so supporting terminals report Pi as waiting. Overlays do not use this option.

Mouse dispatch is fullscreen-only; regular mode leaves the mouse to the terminal.
Forward `handleMouse` and the `focused` getter/setter through wrappers so host focus
reaches the picker. Return the child's `TuiMouseEventResult` unchanged: Pi uses its
handled/focus/render flags for propagation, focus and redraws. Unlike keyboard input,
mouse forwarding does not need an unconditional `requestRender()`. Composed screens
must translate events into the child's last-rendered rectangle and reject outside hits;
see `examples/custom-screen.ts`. Do not enable terminal mouse modes yourself.

`SelectTable` keeps selection visible, wraps up/down navigation and clamps page
moves. Left press selects a visible data row; click confirms that pressed row, even
if no redraw occurred between press and click. Wheel navigation clamps one row at
a time. Chrome, fill and notices are not row targets. It renders single-line, ellipsized rows behind a two-cell _selection gutter_
(`→ ` or `• `), so table content is two cells narrower than the render width.
`maxHeight` is the picker's _line budget_: it covers the table _chrome_ (headers,
borders and header separator), data rows (or the empty message), and the position
line when rows overflow. `maxVisible` optionally caps data rows as well (the _row cap_).
The _row capacity_ is how many data rows actually fit: the smaller of the row cap and
what the line budget leaves after chrome and any position line.
The _screen_—your `ctx.ui.custom` component that hosts the picker—owns hints, text
input, sorting, redraws and completion via `done`.
The bundled `examples/custom-screen.ts` composes Pi's `Input` with `setFilter`,
picker framing and configured navigation hints. Type to filter task names/statuses;
backspace edits, escape clears a nonempty filter before closing, and ctrl+c cancels.
`ctrl+s` toggles task sorting (unless bound to a selection action), with an arrow
in the Task header. The window shrinks on short terminals; very short terminals
show a resize/cancel recovery view instead of allowing invisible selection.
The example uses `fill: true` to keep its centred panel height stable while filtering.

## Options and API summary

`new Table<Row>({ columns, rows, ...options })` accepts literal cell values:
strings, numbers, booleans, `null`, `undefined`, and readonly `CellSpan[]` arrays.
Nullish values display as empty cells. Terminal controls are stripped; cells wrap
by default. Each span is `{ text: string; token?: string }`; tokens are opaque,
consumer-defined semantics, not ANSI sequences.

### Columns

Each `TableColumn<Row>` requires a unique `id`, `header` and pure synchronous
`value(row)` accessor.

| Option                         | Meaning / default                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `width`                        | Fixed positive integer content width in terminal cells, excluding padding                             |
| `minWidth`, `maxWidth`, `grow` | Automatic sizing instead of `width`; minimum `1`, maximum `10,000`, surplus weight `1`                |
| `shrink`                       | Automatic sizing only: `false` preserves natural content width (capped by `maxWidth`); default `true` |
| `align`                        | `"left"` (default), `"center"` or `"right"`                                                           |
| `overflow`                     | `"wrap"` (default) or `"ellipsis"`                                                                    |
| `label`                        | Hidden-column notice and accessibility text, default `header`; displayed headers and sizing unchanged |
| `priority`                     | Finite importance, default `0`; lower-priority columns hide first on narrow screens                   |
| `compare(a, b)`                | Optional row comparator for `sortRows`                                                                |

Column widths (`width`, `minWidth`, `maxWidth`) must be integers from 1 to 10,000.
`grow` accepts finite weights from 0 to 1,000, including fractions; zero disables
surplus growth but still allows natural sizing.

Columns restore when space returns. The first highest-priority column, the
_primary column_, is always retained; if it cannot fit, a too-narrow notice replaces the table.
`measure(width).hiddenColumns` returns `{ id, header, label }[]` for a screen-owned hidden-column notice.
`Table.measure(width)`, `Table.getWindow(width)` and `SelectTable.measure(width)`
never invoke table or picker styling callbacks, including cold queries and queries
after updates. They may validate options, evaluate pure synchronous value accessors,
and normalize, size and wrap the full dataset. Queries share prepared geometry with
render but never populate styled output; this is not a constant-time or speedup promise.
Window updates reuse preparation; theme updates refresh only styled output. Width,
data, columns, configuration changes and `invalidate()` refresh geometry. Returned
metadata is defensive; external mutations still require invalidation.
Use `label` for notices and accessible descriptions (for example, `header: "P",
label: "Priority"`). Omitted labels fall back to the original `header`; `header`
remains unchanged.

Use `shrink: false` (a _non-shrinking column_) for identity columns such as refs,
IDs and filenames. Their natural width (the widest visible header or explicit cell line across all rows,
respecting `minWidth` and `maxWidth`) becomes their minimum: other columns shrink,
then lower-priority columns hide. Priority still applies to the non-shrinking column
itself; it can hide after less important columns. If the primary column cannot
fit, the usual too-narrow notice is shown instead of truncating it. `setRows`
remeasures content automatically; no per-update `setColumns` is needed.

### Table options

| Option                            | Meaning / default                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `border`                          | `"none"` (default), `"square"`, `"rounded"` or `"ascii"`                                                                  |
| `showHeader`, `showRowSeparators` | `true`, `false`                                                                                                           |
| `padding`                         | Nonnegative integer, default `1`; gap between unbordered columns, per-side cell padding with borders                      |
| `expand`                          | Fill available width, default `false` (content-sized)                                                                     |
| `emptyText`                       | `"No rows"`; `""` suppresses the message                                                                                  |
| `theme`                           | Optional `TableTheme<Row>` styling callbacks (recipe below)                                                               |
| `window`                          | Optional `{ offset, maxHeight, keepVisible? }` whole-row window; indices are zero-based, height includes the entire table |

`render(width): string[]` renders at an integer terminal width from 0 to 10,000.
`padding` also accepts integers from 0 to 10,000. Out-of-range sizing values throw
`RangeError`.
`getWindow(width)` returns `{ start, end, total, status }`, with half-open row
bounds and status `"ready"`, `"too-narrow"` or `"blank"` (zero width or no columns,
so nothing renders). Windowed rendering
sizes columns from the full dataset; retain `start` as the next scroll offset.

Update with `setRows(rows)`, `setColumns(columns)`, `setTheme(theme)` or
`setWindow(window | undefined)`. `replaceOptions(options)` replaces the full
configuration, resetting omitted options to defaults. Use `invalidate()` after
external mutations or theme changes; invalidation alone does not request a redraw.

### Selection and sorting

`new SelectTable<Row>(options)` takes table options except `window` and
`showRowSeparators`, plus required `getRowId(row)`, pi-tui `selectTheme` and
`keybindings`.
Supply `maxHeight` (a nonnegative safe integer line budget), `maxVisible`
(a positive safe integer data-row cap), or both. IDs must be unique nonempty strings.
The line budget always wins over the row cap. Set `fill: true` to keep the rendered
height exactly `maxHeight` as rows change or filtering narrows results. It defaults
to `false` and has no effect without `maxHeight`. Unstyled blank lines follow the
table (including its bottom border), before any position line; they have no row
context and do not change selection, paging or confirmation. This keeps centred
overlays from shifting vertically. Zero-width renders and budgets below the
minimum still return `[]`.
For nonempty results, the minimum
budget is one data row, one header line when enabled, two border lines plus a
header separator when bordered, and one position line if any rows would be hidden.
Set `showPosition: false` to omit that line and its height reservation when the screen
shows position elsewhere. It defaults to `true`; `getPosition()` works in either mode.
Empty results need room for the empty message and the same chrome (no position line).
Below this minimum, `render()` returns `[]`; selection input is disabled but cancel
still works. Selection is retained for recovery when the budget grows. These
height guarantees assume styling callbacks preserve the supplied text, as required
by the theme contract.
Pass the `KeybindingsManager` that Pi injects into the `ctx.ui.custom` factory
as `keybindings`, and build displayed hints from the same manager. pi-table's
compiled module can resolve its own pi-tui copy, whose module-global bindings do
not include the user's configuration.
Optional synchronous callbacks are `onSelect(row)`, `onCancel()` and
`onSelectionChange(row | null)`; they can also be assigned as properties.
Keyboard confirm fires `onSelect` only when the current selection has the same ID and row
reference as the selected data row visible in the most recent successful `render()`.
The initial selection and selection changes from row updates, filtering, `select`
or navigation must be rendered before confirmation. Replacing a row object, even
with the same ID, also requires a render; unchanged selections remain confirmable.
A render with zero width, insufficient height, or a too-narrow notice clears this
confirmation guard until a later render shows the selected row again. Shrinking
the line budget below one row disables confirmation immediately, even before
rendering. `measure()` does not set the confirmation guard. In-place row mutations are not
detected; replace row objects when updating actionable data.
Mouse confirmation instead validates the pressed visible row's ID and reference
against the last-rendered hit map and current data. It can explicitly confirm a
visible row without first painting that row as selected; the keyboard guard is unchanged.

`onRemoved: "neighbor" | "clear"` controls selection when `setRows` or `setFilter`
removes the selected ID. The default, `"neighbor"`, selects the row at the old
position (or the last row). With `"clear"`, selection becomes `null` and
`onSelectionChange(null)` fires. It stays cleared across subsequent updates,
including clearing the filter or repopulating empty results, until `select(id)`
or nonzero navigation selects a row. Navigation from a cleared selection starts
at the first filtered row; confirm does nothing until a row is selected.
Both modes initially select the first row and preserve surviving IDs across
updates and reordering.

- `setRows(rows)` preserves selection by ID across replacement or reordering.
- `setFilter(predicate | undefined)` filters the full row set or clears filtering.
- `updatePresentation({ emptyText?, padding?, border?, showHeader?, expand? })` merges presentation
  settings without replacing rows, filtering or selection. Omitted settings are retained;
  explicit `undefined` restores their defaults (`emptyText` defaults to `"No matching rows"`).
  Scroll offset is retained unless the new row capacity requires adjustment to keep
  selection visible and the window filled. Invalid sizing throws the same `RangeError`
  as construction, leaving settings and state unchanged. Request a host redraw afterward.
- `getSelected(): Row | null` and `select(id)` read/change the selection among filtered rows.
- `moveBy(delta, { wrap?: boolean }?)` moves by a safe-integer delta through filtered
  rows, wrapping by default; `{ wrap: false }` clamps at the first/last row.
- `pageUp()` and `pageDown()` move by the current row capacity, clamping at boundaries.
  Programmatic navigation works even when unfocused, keeps selection visible, and
  fires `onSelectionChange` only when selection changes; empty results are a no-op.
- `getPosition()` returns the one-based filtered `{ position, total }` (position 0 when no row is selected).
- `setMaxVisible(count)` resizes the positive-integer row cap, preserving selection.
- `setMaxHeight(lines)` resizes the entire component's line budget, preserving selection
  and recalculating row capacity and paging after resizing, row updates or filtering.
  Screens reserve only their own framing/input/hints, not table chrome.
- `render(width)`, `measure(width)`, `handleInput(data)`, `handleMouse(event)`,
  `invalidate()`, `setColumns(columns)` and `setTheme(tableTheme, selectTheme?)` support integration.
- `focused = false` quiets the selection marker and disables keyboard input; a mouse press can request focus.
- `capturesViewportInput = true` keeps fullscreen page keys with the focused picker
  rather than scrolling the transcript. Forward this property through custom-screen wrappers.
- Cell theme context includes `selected` (row selection, even when unfocused) and
  `focused` (table focus for every row). Plain `Table` omits both. Use these to
  style selection in every column when cell colors override `selectedText`.
- `getNavigationState()` exposes `canMoveUp`, `canMoveDown`, `canPageUp`,
  `canPageDown`, `canConfirm` and `hasMoreRows` for screen-owned hints.
  `canConfirm` describes keyboard confirmation, including its guard, focus and height;
  query it after rendering the table to reflect that render. Mouse confirmation targets a visible row explicitly.

`sortRows(rows, columns, { columnId, direction })` returns a stable sorted copy
using the column's required `compare` callback. Direction is `"ascending"` or
`"descending"`. Supply the ordered rows with `setRows`; tables never sort automatically.

Types are exported from `@pmbaumgartner/pi-table`, including `TableColumn`, `TableOptions`,
`CellSpan`, `CellValue`, `TableTheme`, `TableMeasurement`, `TableWindow`, `TableWindowInfo`,
`SelectTableOptions` and `SelectTableNavigationState`.

## Live theme recipe

Use a live theme accessor, not pre-colored data. Callbacks must be pure,
synchronous terminal styling: preserve the supplied text and width, style the
whole supplied segment or run, and close their own attributes. Avoid full SGR resets
when inheriting a parent background.

```ts
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TableTheme } from "@pmbaumgartner/pi-table";

type Task = { name: string; status: string };

export function taskTheme(current: () => Theme): TableTheme<Task> {
  return {
    header: text => current().style(text, { bold: true }),
    cell: (text, { row, columnId, selected, focused }) => {
      if (selected && focused) return current().fg("accent", text);
      if (columnId !== "status") return text;
      if (row.status === "Done") return current().fg("success", text);
      if (row.status === "Running") return current().style(text, { bold: true });
      return current().fg("muted", text);
    },
    emptyText: text => current().fg("muted", text),
    border: text => current().fg("border", text),
  };
}
// Pass theme: taskTheme(() => ctx.ui.theme) when constructing your table.
```

Keep labels readable without color. Forward host invalidation to the component;
row setters already invalidate data, so there is no need to reinstall the theme
on every update.

For a tool-result integration, see [the opt-in recipe](docs/tool-result.md).

### Inline semantic styling

Return readonly span arrays to combine semantic prefixes and search matches without
pre-colored data. A cell whose accessor returns spans is a _rich cell_. After layout,
its output is cut into _runs_: stretches of one physical line that share a token
(a run may join several spans, or be generated padding). `theme.span(text, token, context)`
styles every nonempty run, including unstyled text and generated padding/ellipsis
(`token === undefined`). It bypasses `theme.cell` for rich cells; without `span`, rich cells fall back to
whole-cell `cell` styling. Scalar cells keep their existing `cell` behavior.
Selection/focus context is also available to `span` in `SelectTable`; the callback
chooses selection-versus-match precedence and unknown-token fallbacks.

Layout uses the concatenated normalized plain text, not individually laid-out
spans; graphemes stay intact across token boundaries. Generated content has no
token. Sorting remains comparator-only: compare underlying semantic fields, not
span arrays. Filtering and the choice of matching policy belong to the screen.

For literal substring highlighting, use the pure helper next to your span theme hook:

```ts
import { matchSpans } from "@pmbaumgartner/pi-table";

// In a column accessor; theme.span resolves the "match" token:
const titleSpans = matchSpans("Build build", "BUILD");
// [{ text: "Build", token: "match" }, { text: " " }, { text: "build", token: "match" }]
```

`matchSpans(text, query, options?: MatchSpansOptions): CellSpan[]` marks all
occurrences, including overlaps. Options are `token` (default `"match"`) and
`caseSensitive` (default `false`). Matching expands to whole graphemes and
coalesces touching highlighted runs; concatenating span texts reproduces the input
exactly. Empty or unmatched queries return one plain span (also for empty text).

Case-insensitivity uses locale-independent JavaScript lowercasing per grapheme,
with mapped offsets even when lengths change (such as `İ` → `i\u0307`). It is not
full Unicode case folding: `ß` does not match `ss`, and context-sensitive casing
across graphemes (such as Greek final sigma) is not applied. No canonical Unicode,
whitespace, or terminal-control normalization is performed by the helper: pass
literal source text, not padded/styled output. Rendering still normalizes spans
normally. Screens needing other matching semantics should supply their own spans.
Invalidate the table and request a redraw when the query changes.

Run `pi --extension ./examples/styled-spans.ts`, then `/table-spans`, for a live-theme
semantic-prefix/search-match example. It invalidates after query edits and forwards
host theme invalidation without rebuilding colored data. See the
[styled-span decision](docs/styled-spans.md) for the full contract.
For development, run `npm run check` (format, lint, types and tests) and
`npm pack --dry-run` to inspect the package contents.
