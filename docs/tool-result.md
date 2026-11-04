# Tool-result table recipe (Pi 1.5.0)

This opt-in adapter restyles **list results of the installed Pi `todo` example**.
It adds no agent-facing tool and changes neither execution nor model content.
The library itself registers nothing. No chat or tool-result event interception
is used. The adapter deliberately overrides that tool's result renderer for list
calls; it delegates other actions and tools to the existing renderer.

From a repository checkout (after `npm ci`):

```sh
npm run build
pi --no-extensions \
  --extension ./node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts \
  --extension ./examples/tool-result.ts
```

From a consumer project with `@pmbaumgartner/pi-table` installed in
`node_modules/@pmbaumgartner/pi-table`, the library is already built. The examples need
Pi coding-agent/TUI 1.5.0 or newer; install Pi locally if needed, then run from
the consumer project root:

```sh
npm install --save-dev @earendil-works/pi-coding-agent@1.5.0
npx pi --no-extensions \
  --extension ./node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts \
  --extension ./node_modules/@pmbaumgartner/pi-table/examples/tool-result.ts
```

Use equivalent absolute paths for other installation layouts. The adapter and
its support files are bundled in the npm package; `todo.ts` comes from the
separately installed Pi package.

Explicitly loading `todo.ts` supplies the domain operation, not a table tool.
Ask Pi to add several todos (including a long or multiline value), then list
these todos. The original todo tool sends full todo text to the model, so print,
JSON, and RPC consumers still get useful results without the TUI adapter.
For a real large-result producer, bound model-facing content during execution
and supply a durable file/resource reference; do not truncate data in a renderer.

## Preview and expansion

Collapsed: target (`Todos list`), final/partial/failure result state, total and done
counts, then a table header and at most five physical data lines. Long values wrap
and explicit newlines are retained. Table windows include only **whole rows**:
a wrapped todo that cannot fit is omitted entirely, even if it is the first row.
The preview can therefore leave some or all of its data-line budget unused.
When todos remain, a muted `... (N more todos, ctrl+o to expand)` footer
uses the renderer's injected `context.keyHint("app.tools.expand", "to expand")`
to follow Pi's configured binding, even when the extension has its own Pi dependency.
The count is omitted dataset rows, not physical lines. Small results that fit
and empty results have no omission/shortening footer.

Set the collapsed `window` on the table, and read `getWindow()` at the same
width used for rendering (the example starts at offset zero):

```ts
table.setWindow(expanded ? undefined : { offset: 0, maxHeight: 1 + previewLineLimit });
// Inside render(width):
const lines = table.render(width);
const { end, total } = table.getWindow(width);
if (end < total) {
  lines.push(
    truncateToWidth(
      theme.fg(
        "muted",
        `... (${total - end} more todos, ${context.keyHint("app.tools.expand", "to expand")})`,
      ),
      width,
    ),
  );
}
```

Here `maxHeight` budgets the **entire table**, including its one-line header;
summary, hidden-column notice, and omission footer are outside that budget.
`getWindow()` reports half-open row bounds `{ start, end, total, status }`, not
line counts. Table sizes columns using all supplied rows, so do not pre-slice
rows or rendered lines. Expansion clears the window with `table.setWindow(undefined)`
to show all rows. Re-read the metadata
after resizing because wrapping changes how many complete rows fit. See the
[Table options](../README.md#table-options) for window options.

Expanded using Pi's tools-expand binding (default Ctrl+O): **all rows and full
values of visible columns**, including multiline text and long IDs, with wrapping rather than ellipsis
or whitespace flattening. There is no separate detail command or editor dialog.
Both views use content-sized columns to keep short values adjacent, with a
100-terminal-cell reading-width cap for long values. At 80 and 60 cells all three
columns are visible; the five-cell `State` header fits without truncation.
State describes each todo (`Open` or `Done`); result state describes the tool
result (`Failed`, `Updating` or `Done`). A `Done` result need not contain only
completed todos.

Both views hide secondary columns only when their minima no longer fit: below
12 cells State disappears; below 6 ID disappears too. Todo text has highest
priority, then ID, then State. A separate muted line says
`Hidden: State · widen to show` or `Hidden: ID · State · widen to show`.
Widening restores fields and removes the notice. Very narrow widths truncate
notices too. Expansion removes the preview line cap, not the width constraint;
widen to recover hidden fields.

Partial snapshots are labeled Updating and can be expanded immediately. Failed
results show supplied failure text in either mode; absent structured details use
unavailable counts, never a fabricated empty success. Failure text also wraps,
with a five-line collapsed cap and an expand hint only when more lines exist.
In non-UI modes full values remain in original tool content/details.

## Integration contract

`examples/tool-result.ts` imports `Table` from `@pmbaumgartner/pi-table`, not source
internals. It adapts the shipped todo details (`action`, `todos`, optional
`error`) and validates that shape. If adopting another domain tool, change the
name and details adapter together. Rendering does no IO and never mutates domain rows.
The renderer reuses `context.lastComponent` when it is the adapter's own view and
updates it in place: a new result replaces the rows, an expansion toggle changes
only the window, and a new theme refreshes styled cells. Redraws and toggles of a
settled result therefore keep Table's prepared geometry. Another renderer's
component is never reused. Columns declare their priorities and Table selects the visible
subset from their minimum widths at the supplied render width. The extension
uses `table.measure(width).hiddenColumns` to build its own hidden-header notice;
the core adds no hidden-column notice. No column replacement is needed when resizing,
so same-width rendering retains Table's cache.
The unbordered full/ID-and-text/text-only layouts reserve 11/5/0 terminal cells
for fixed fields and column gaps, with no selection gutter. Todo text has a
one-cell minimum and wraps at any positive available width. Expand to read
long/multiline values beyond the preview cap. Use the renderer's supplied
component width, already reduced by Pi host tool-shell insets, not terminal width;
do not subtract those insets again.
`invalidate()`
clears Table's cached themed cells; styling callbacks read the injected current
Theme. The Pi host retains its default tool shell and call renderer.

Focused checks in a repository checkout: `node --test test/tool-result.test.mjs`
(after `npm run build`), or `npm run check`. Tests are not included in the tarball. Tests cover bounded collapse/expansion, resize down/back,
partial/failure/empty states, theme invalidation, in-place updates of the previous
row component, and full wrapped values in expansion.
