# Tool-result table recipe (Pi 1.1.0)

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

From a consumer project with the local tarball installed in
`node_modules/@local/pi-table`, the library is already built. The examples need
Pi coding-agent/TUI 1.1.0 or newer; install Pi locally if needed, then run from
the consumer project root:

```sh
npm install --save-dev @earendil-works/pi-coding-agent@1.1.0
npx pi --no-extensions \
  --extension ./node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts \
  --extension ./node_modules/@local/pi-table/examples/tool-result.ts
```

Use equivalent absolute paths for other installation layouts. The adapter and
its support files are bundled in the local tarball; `todo.ts` comes from the
separately installed Pi package.

Explicitly loading `todo.ts` supplies the domain operation, not a table tool.
Ask Pi to add several todos (including a long or multiline value), then list
these todos. The original todo tool sends full todo text to the model, so print,
JSON, and RPC consumers still get useful results without the TUI adapter.
For a real large-result producer, bound model-facing content during execution
and supply a durable file/resource reference; do not truncate data in a renderer.

## Preview and expansion

Collapsed: target (`Todos list`), final/partial/failure result state, total and done
counts, then a table header and at most five physical table lines. Long values wrap
and explicit newlines are retained, so even one very long todo stays bounded.
When table lines remain, a muted `... (N more lines, ctrl+o to expand)` footer
uses `keyHint("app.tools.expand", "to expand")` to follow Pi's configured binding.
The count is the exact number of remaining rendered table lines at the current
width, not a row count. Small and empty results have no omission/shortening footer.

Expanded using Pi's tools-expand binding (default Ctrl+O): **all rows and full
values**, including multiline text and long IDs, with wrapping rather than ellipsis
or whitespace flattening. There is no separate detail command or editor dialog.
Both views cap reading width at 100 terminal cells. At 80 and 60 cells all three
columns are visible; the five-cell `State` header fits without truncation.
State describes each todo (`Open` or `Done`); result state describes the tool
result (`Failed`, `Updating` or `Done`). A `Done` result need not contain only
completed todos.

Only the collapsed preview hides secondary columns at narrow widths: below 40
cells it hides State; below 28 it hides ID too. A separate muted line says
`Hidden: State · widen to show` or `Hidden: ID · State · widen to show`.
Widening restores fields and removes the notice. Very narrow widths truncate
notices too. Expansion keeps all columns; below the table's 16-cell minimum,
it shows the core `Needs width 16` fallback (clipped as necessary): widen to read.

Partial snapshots are labeled Updating and can be expanded immediately. Failed
results show supplied failure text in either mode; absent structured details use
unavailable counts, never a fabricated empty success. Failure text also wraps,
with a five-line collapsed cap and an expand hint only when more lines exist.
In non-UI modes full values remain in original tool content/details.

## Integration contract

`examples/tool-result.ts` imports `Table` from `@local/pi-table`, not source
internals. It adapts the shipped todo details (`action`, `todos`, optional
`error`) and validates that shape. If adopting another domain tool, change the
name and details adapter together. Rendering does no IO and never mutates domain rows.
A new component is built for each partial/final callback, avoiding stale rows
and error state. The extension-owned `todoColumnLayout(width)` recipe returns stable
`{ columns, hiddenLabels }` column layouts at the effective preview width (available width
capped at 100). Hidden labels are `[]` at 40 and above, `["State"]` below 40,
and `["ID", "State"]` below 28. The selected column layout supplies both the Table columns
and the field-specific hidden-column notice, with no separate breakpoint
predicate; growing restores the full fields and suppresses the notice.
The unbordered full/ID-and-text/text-only column layouts reserve 15/8/2 terminal cells for fixed
fields and padding, with no selection gutter. At 40/28, text retains 25/20 terminal cells
before wrapping, enough to compare ordinary action/object prefixes. Text-only
aims for 20 terminal cells too; below 22 terminal cells of available component width it is a degraded preview. The
one-terminal-cell core text minimum remains the final fallback (`Needs width 3`, clipped
when necessary). Expand to read long/multiline values beyond the preview cap. Use the renderer's supplied
component width, already reduced by Pi host tool-shell insets, not terminal width;
do not subtract those insets again.
Only a column layout change calls `setColumns`, preserving same-width layout caching.
Like the task example, this small local recipe keeps rendering and the hidden-column notice
consistent without a core API or shared task/todo breakpoint framework.
`invalidate()`
clears Table's cached themed cells; styling callbacks read the injected current
Theme. The Pi host retains its default tool shell and call renderer.

Focused checks in a repository checkout: `node --test test/tool-result.test.mjs`
(after `npm run build`), or `npm run check`. Tests are not included in the tarball. Tests cover bounded collapse/expansion, resize down/back,
partial/failure/empty states, theme invalidation, and full wrapped values in expansion.
