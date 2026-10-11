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

## Preview and detail

Collapsed: target (`Todos list`), final/partial/failure result state, total and done
counts, no dataset. Expanded using Pi's configured tools-expand binding
(default Ctrl+O): at most five single-line rows, capped at 100 terminal cells. At less
than 40 terminal cells of available component width, the Completion field disappears; below 28 only todo text remains. Whitespace
is flattened **only in the preview**; cells use ellipsis. The footer discloses
omitted rows (zero included) and shortened values. A separate muted line outside
Table identifies omitted fields: `Hidden: Completion · widen to show` below 40, or
`Hidden: ID · Completion · widen to show` below 28. Full-column layouts show no
hidden-column notice. Very narrow terminals truncate notices too; widening restores
both the fields and their notice, without promising every label at tiny widths.
Completion describes each todo (`Open` or `Done`); result state describes the tool
result (`Failed`, `Updating` or `Done`). A `Done` result need not contain only
completed todos. The fixed five-terminal-cell Completion column ellipsizes its heading to
`Co...`; the hidden-column notice uses the full label.

Run `/table-todo-detail` for the latest final list on the current branch, or
`/table-todo-detail <tool-call ID>` for a specific list. The expanded preview prints
its tool-call ID—the associated Pi tool call's identifier, not a separate result key.
This supported `ctx.ui.editor` dialog contains **all rows and
unaltered multiline/full values as JSON**, including rows never previewed.
Navigate and copy using the Pi host editor/terminal; exit normally or cancel. Edits are
always discarded. It works with the supported RPC editor dialog too. Unknown
IDs and branches with no list results produce a warning, not stale data.
Partial snapshots are labeled updating; detail becomes available when the
final result has been persisted. Failed results without structured details show
the supplied failure text with unavailable counts, never a fabricated empty
success. In non-UI modes full values remain in original tool content/details;
this dialog command explicitly errors rather than silently doing nothing.

## Integration contract

`examples/tool-result.ts` imports `Table` from `@local/pi-table`, not source
internals. It adapts the shipped todo details (`action`, `todos`, optional
`error`) and validates that shape. If adopting another domain tool, change the
name, details adapter and branch lookup together. The command resolves data
from persisted results on demand, so reload/branch changes need no renderer
state reconstruction. The preview does no IO and never mutates domain rows.
A new component is built for each partial/final callback, avoiding stale rows
and error state. The extension-owned `todoColumnLayout(width)` recipe returns stable
`{ columns, hiddenLabels }` column layouts at the effective preview width (available width
capped at 100). Hidden labels are `[]` at 40 and above, `["Completion"]` below 40,
and `["ID", "Completion"]` below 28. The selected column layout supplies both the Table columns
and the field-specific hidden-column notice, with no separate breakpoint
predicate; growing restores the full fields and suppresses the notice.
The unbordered full/ID-and-text/text-only column layouts reserve 15/8/2 terminal cells for fixed
fields and padding, with no selection gutter. At 40/28, text retains 25/20 terminal cells
(including any `...`), enough to compare ordinary action/object prefixes. Text-only
aims for 20 terminal cells too; below 22 terminal cells of available component width it is a degraded preview. The
one-terminal-cell core text minimum remains the final fallback (`Needs width 3`, clipped
when necessary). Long/multiline values still need the full-detail dialog; a shared
prefix can remain ambiguous even at these widths. Use the renderer's supplied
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
partial/failure/empty states, theme invalidation, and exact full detail retrieval.
