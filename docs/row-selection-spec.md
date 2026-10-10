# Row selection and activation

Status: **proposed**, not implemented. Tracking: Kata `bwk0`.

## Recommendation

Add opt-in row selection in two small pieces:

1. A `RowSelection<Row>` controller owns the selected row's identity and emits selection/activation callbacks.
2. `Table<Row>` accepts selection presentation state and draws a visible row marker.

The consuming extension still owns keyboard bindings, focus, viewport/paging, action execution, and Pi lifecycle. A passive widget or transcript table does not acquire keyboard focus merely because it displays a selection.

**Selection means “this is the current row”; activation means “perform the primary action on this row.”** Moving through rows must never implicitly execute that action.

This preserves the current framework's useful boundary: `Table` renders and measures; its consumer owns interaction. It also supports extensions that already manage their own selection: they can use the visual API without the controller.

## User experience

### Entering selection

For a table displayed in a widget or transcript:

- The extension supplies a discoverable command, for example `/tasks`, to open an interactive table using `ctx.ui.custom`.
- An optional registered shortcut invokes the same command behavior. This library does not reserve a global key or install a raw terminal-input listener.
- The interactive screen opens with the table focused and its first row selected. Reopening may restore the previously selected ID if the extension explicitly retains it; otherwise it starts fresh.
- The original widget/transcript remains passive. Do not advertise arrow-key controls there while the editor owns input.

For a table already inside a custom screen, opening that screen can enter selection directly. A screen with several independently focusable regions may use Tab/Shift+Tab to enter or leave the table; that screen owns the focus order. There is no required extra “selection mode” inside a dedicated table screen.

### Navigation and action

Use Pi's configured `tui.select.up`, `tui.select.down`, `tui.select.confirm`, `tui.select.cancel`, and optional `tui.select.pageUp`/`tui.select.pageDown` bindings, not hard-coded terminal sequences. Derive hint labels from the same bindings used for input:

- Up/Down: move by one logical row, regardless of wrapped line count; clamp at the ends.
- Confirm (Enter by default): activate the selected row once per accepted key event.
- Cancel (Escape/Ctrl+C by default): close the dedicated screen and restore host input. In a nested view, back out one level instead.
- Page Up/Down, when the consumer implements paging: switch page and select its first logical row. At a boundary, do nothing. Ordinary Up/Down crosses page boundaries automatically.

Selection alone does not close the screen. Activation does not automatically close it either: a picker may call `done(selectedRow)`, while an inspection screen may open details or remain open after an action.

The primary action has a concrete hint such as `enter inspect`, `enter open`, or `enter choose`, rather than the ambiguous `enter select`. Only show enabled controls. With no activation callback, omit the action hint and treat confirm as a no-op. If an action is unavailable for a particular row, the consumer suppresses activation and explains why; that row can still be selected and inspected. Do not add printable navigation keys such as `j`, `k`, or `q`.

### Illustrative layout

This is a text mockup, not a captured runtime view:

```text
 Tasks · 2 of 24

   Task                     Status     Time
   Build application        Done        12s
 → Run integration tests    Running      8s
   Generate documentation   Queued       0s

 ↑↓ move  enter inspect  esc close
```

At roughly 60 columns, hide secondary columns using the consumer's existing responsive policy:

```text
 Tasks · 2 of 24

   Task                         Status
   Build application            Done
 → Run integration tests        Running
   Generate documentation       Queued

 ↑↓ move  enter inspect  esc close
```

Use a two-cell marker gutter: `→ ` for the focused selected row, `• ` for a retained selection in an unfocused table, and two spaces elsewhere. ASCII-bordered tables use `> ` and `* ` respectively. Marker shapes distinguish focus without relying on color.

Highlight the primary identifying cell in accent when focused. Keep status colors and labels meaningful rather than recoloring every field. Unfocused selection uses quiet styling. No reverse-video or full-row background is required in v1.

Wrapped rows receive the marker on their first physical line only; selected cell styling applies to every physical segment, including filler blanks. Headers, separators, empty messages, and continuation lines reserve the same blank gutter so columns never shift as selection moves. Keep existing borders; do not add a second box for selection.

## Proposed public API

All declarations below are proposals, not currently available exports.

### Selection controller

```ts
export interface SelectedRow<Row> {
  readonly id: string;
  readonly row: Row;
  /** Index in the controller's complete ordered/filtered dataset. */
  readonly rowIndex: number;
}

export interface RowSelectionChange<Row> {
  readonly previous: SelectedRow<Row> | null;
  readonly current: SelectedRow<Row> | null;
  readonly reason: "navigation" | "programmatic" | "rows";
}

export interface RowSelectionOptions<Row> {
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  onSelectionChange?: (event: RowSelectionChange<Row>) => void;
  onActivate?: (selection: SelectedRow<Row>) => void | Promise<void>;
}

export declare class RowSelection<Row> {
  constructor(options: RowSelectionOptions<Row>);
  getSelected(): SelectedRow<Row> | null;
  setRows(rows: readonly Row[]): void;
  select(id: string | null): void;
  move(direction: "previous" | "next"): void;
  first(): void;
  last(): void;
  activate(): Promise<boolean>;
}
```

Controller contract:

- Initially unselected. Construction emits no callbacks. A host calls `first()` after wiring its view to enter selection, or `select(id)` to restore a known selection.
- IDs are stable, unique, nonempty strings. Duplicate/invalid IDs throw before replacement; old rows and selection remain intact. `getRowId` is pure and synchronous. The controller snapshots array order and IDs at construction/`setRows`, retaining row references without mutating caller-owned data. Call `setRows` to apply changes.
- `select(null)` clears selection. Selecting an unknown ID throws without changing state; hosts restoring saved IDs must check membership first.
- `move` clamps; from no selection, `next` chooses the first row and `previous` chooses the last. `first` and `last` are navigation operations. All navigation is a no-op for an empty dataset.
- `setRows` preserves the selected ID through reordering and replacement objects, updating its row and index. If that ID disappears, selection becomes null. It does **not** silently select a different action target. If the user then presses Down, navigation starts at the first row.
- No implicit restoration when a filtered-out ID returns. A consumer wanting that policy can retain the ID separately.
- `onSelectionChange` runs synchronously after committed state changes, once per operation, when the selected ID, row reference, or index changes. It receives `rows` for reconciliation, `programmatic` for `select`, and `navigation` for movement. No-op operations emit nothing. No selection callback runs during rendering or measuring.
- Selection callbacks are notifications, not vetoes. Exceptions propagate and do not roll back committed state. Callbacks must not synchronously mutate the same controller; async preview work must catch its own failures and ignore stale completions.
- Returned/event descriptors are fresh snapshots, not mutable controller internals. They retain the row reference rather than deep-cloning domain data. Replace row objects and call `setRows` for observable updates; in-place mutation is not an event source.
- `activate()` captures the current selection and invokes `onActivate` exactly once. It resolves `false` if there is no selected row or no callback, and `true` after the callback succeeds. It rejects on callback failure. A successful dispatch does not assert that any domain mutation occurred.
- Activation never changes selection, emits a selection-change event, changes focus, or closes UI. No terminal dependencies, redraw scheduling, timers, subscriptions, or persistence live in the controller.
- Concurrent activation calls are not serialized by this primitive. The host must gate repeated keys while its action is pending; see the lifecycle contract below.

### Table presentation

Extend the existing types and class:

```ts
export interface TableSelection {
  /** Index in Table's current rows, NOT the controller's full dataset. */
  rowIndex: number | null;
  focused: boolean;
}

// Add to TableOptions<Row>:
selection?: TableSelection;

// Add to Table<Row>:
setSelection(selection: TableSelection | undefined): void;

// Add to CellContext<Row>:
selected: boolean;
selectionFocused: boolean; // selected && selection.focused

export interface SelectionMarkerContext<Row> {
  row: Row;
  rowIndex: number;
  focused: boolean;
}

// Add to TableTheme<Row>:
selectionMarker?: (text: string, context: SelectionMarkerContext<Row>) => string;
```

`selectionMarker` is invoked only for the selected row's first-line marker. Its index is local to the table and `focused` describes that table's focus. It follows the existing trusted, synchronous, width-preserving SGR decorator contract. The gutter is not a data column.

Presentation contract:

- Omitted `selection` means no gutter and no selected cells. Existing display-only output retains its geometry.
- Providing `selection`, even with a null index, reserves two terminal cells outside the table's left edge. It is not a sortable/data column and adds no grid junctions.
- `setSelection(undefined)` disables this presentation. Like other setters, it invalidates cached output but never schedules a redraw or emits an event. `setOptions` remains full replacement; omission removes selection presentation.
- Non-null indices must be nonnegative safe integers. Invalid presentation replacements throw before changing configuration or cache. An index beyond the current slice renders no selection rather than throwing. This permits temporary candidate slices during measurement; the host must install the correct local index before displaying a page.
- Table stores a copy of the presentation object. It does not retain a reference to the controller or derive identity from row values.
- Available content width is the supplied width minus the gutter. Minimum-width diagnostics include the gutter in their reported requirement. At widths below two cells, render a safely clipped diagnostic; width zero still produces no output. No columns still produces no output.
- The gutter adds no output lines. `measure().rows` continues to describe logical-row physical line ranges, excluding separators. Its height matches `render()` exactly. Width reservation may legitimately change wrapping and total height compared with an unselectable table.
- `selected`/`selectionFocused` are false when selection is absent or the local index is out of range. The existing `cell` callback can choose selected styling in one pass, avoiding nested decorators that overwrite status colors or reset inherited backgrounds.
- Default marker output is literal and works without any theme. Pi examples supply accent/muted decoration via a live theme accessor. Changing host themes invalidates cached output as it does today.

## Consumer wiring

Illustrative fragment inside a host-owned screen, omitting layout and key routing:

```ts
const table = new Table<Task>({
  columns,
  rows,
  selection: { rowIndex: null, focused: true },
  theme: {
    cell: (text, cell) =>
      cell.selectionFocused && cell.columnId === "name"
        ? currentTheme().fg("accent", text)
        : text,
    selectionMarker: (text, cell) =>
      currentTheme().fg(cell.focused ? "accent" : "muted", text),
  },
});

const selection = new RowSelection<Task>({
  rows,
  getRowId: row => row.id,
  onSelectionChange: ({ current }) => {
    table.setSelection({ rowIndex: current?.rowIndex ?? null, focused: true });
    tui.requestRender();
  },
  onActivate: ({ row }) => done(row), // Picker policy; inspection can stay open.
});
selection.first();
```

In this unsliced example, controller and table indices coincide. The screen maps configured navigation bindings to `move`, confirm to guarded `activate()`, and cancel to `done(undefined)`. It catches activation failures; the callback above is only a simple synchronous picker example, not an async action runner.

For an optional preview, `onSelectionChange` can notify the consumer or start a cancellable read. For multiple actions, `onActivate` can open a built-in action-choice dialog for the captured row. An action registry, action columns, per-row shortcut definitions, and a general event bus are not needed in v1.

## Sorting, paging, and refresh

The controller receives the **entire current ordered/filtered dataset**, never just the page slice. Sort with the existing `sortRows` helper, then reconcile controller rows. Sorting preserves identity rather than keeping an index that may now refer to another row.

The host performs one coordinated update:

1. Compute ordered/filtered rows outside rendering.
2. Reconcile controller state and fit pages using the existing measurement approach, with the selection gutter enabled for every candidate.
3. Find the page containing the selected global index; retain the current page if no selection exists, clamping when necessary.
4. Install the page slice in `Table`, then set the local selected index to `globalIndex - page.start`, or null when not present.
5. Prepare caption/hints and request one redraw.

The simple callback fragment above should be replaced by a host batching/synchronization function for a paged screen. Do not repaint an old page from inside a reconciliation callback halfway through an update.

`examples/height-paging.ts` currently calls `table.setRows()` repeatedly while measuring candidate slices. Those calls must remain presentation-only: they must never clear controller state or trigger callbacks. This is a key reason not to store identity selection directly in `Table`.

Up/Down crossing a page boundary shows the newly selected row. Resizing preserves identity and refits the page around it. If a logical row cannot fit, show a resize/row-fit message and keep close/navigation recovery available; do not activate an invisible row. The same activation guard applies when the table is too narrow, hidden, or has no selection. Empty screens show a helpful message such as `No tasks. Close and create a task.` and retain cancellation.

Keep close and the primary action hints ahead of secondary sort/page metadata under pressure. At ordinary, 80-column, and roughly 60-column widths, reduce secondary columns before losing the identifying column. Do not change selected identity merely because a column disappears.

## Async actions and lifecycle

The consumer, not `Table` or the controller, owns action state:

- Before activation, check table focus, visible selected-row availability, and `pending === false`.
- Set pending synchronously before calling/awaiting `activate`; block repeated confirm and, for the first example, row navigation until it settles. Keep close available.
- Capture the selected ID/row for the request; do not retarget an in-flight operation to whatever is selected later. Revalidate domain permissions/current data at execution time where needed.
- Show a stable-height pending label for slow work, delayed roughly 150–300 ms to avoid flashing. Use the concrete verb, such as `Opening task...`.
- Catch rejected activation promises, clear pending in `finally`, and retain an actionable error while the view remains open. Route late failures to the owning operation's durable error/reporting surface rather than resurrecting a closed table.
- Cancel/close dismisses UI; it is not rollback. Abort a request only when the action supports cancellation, and label that separately. Destructive actions require consumer-owned confirmation naming the captured target or an undo.
- Use a closed flag/request generation and an `AbortController` where appropriate. Late completion must not redraw disposed components, restore stale selection, or reopen a screen.
- Finish custom UI through `done(...)`; dispose host timers/subscriptions and ignore later callbacks. Restore focus through Pi, not terminal manipulation.

Guard interactive examples with `ctx.mode === "tui"`. In RPC/print modes, keep table/data output useful and report that interactive selection needs the terminal UI; do not interpret absent UI as confirmation.

## Scope and implementation outline

V1 includes single-row selection, stable identity, explicit activation, focus-aware markers, cell theme context, and a runnable Pi example with paging integration.

Not included: multi-select/checkboxes, cell editing, mouse selection, built-in filtering, automatic scrolling/virtualization, an action registry, selection persistence, a global enter-table shortcut, or automatic keyboard interception. Consumers can compose Pi inputs and dialogs without making this a data-grid framework.

Proposed changes:

- `src/selection.ts` (new): controller and reconciliation behavior.
- `src/types.ts`: selection/event types and visual/theme context additions.
- `src/table.ts`: selection setter and cache invalidation.
- `src/render.ts`: width reservation, gutter assembly, and selected cell context.
- `src/index.ts`: new public exports.
- `examples/custom-screen.ts`: focused navigation, meaningful primary action, selection-preserving sorting/paging, correct close behavior.
- `examples/task-table.ts`: stable example row IDs and selected-cell styling as needed; update the custom-screen's row construction and affected fixture callers together.
- `README.md`: API and integration guidance, including host/controller/Table ownership.

Do not introduce a dependency on `pi-coding-agent` into the core library. Keybinding and UI integration remain in consuming extensions/examples. Implementation does not authorize package publication.

## Acceptance criteria

Focused behavioral tests should demonstrate:

- Navigation operates on logical rows, clamps, and never activates implicitly.
- Explicit activation receives the correct original row, ID, and current dataset index; absence of selection does not invoke the action; callback failure rejects.
- Identity survives sorting/replacement objects; removal clears selection; empty updates and no-op operations follow the documented callback contract.
- Invalid ID replacement preserves the prior controller state.
- Selected styling/markers identify the correct wrapped row without shifting columns; output and measurements obey width/height contracts, including borders and no-color output.
- Candidate page measurements do not alter controller selection or emit events; local/global index mapping activates the intended row across page changes.
- Theme/focus/selection updates invalidate presentation correctly.
- The example suppresses duplicate activation while pending and prevents late completion from modifying a disposed screen.

Manual verification should cover ordinary width, 80 columns, around 60 columns, tiny width/height, light/dark/no-color appearance, multiline rows, sorting, refresh/removal, reopening, keyboard remapping, editor-focus restoration, and regular/fullscreen Pi composition with other widgets present.

## Evidence and current verification

This proposal is based on current `src/table.ts`, `src/types.ts`, `src/render.ts`, `examples/custom-screen.ts`, and `examples/height-paging.ts`, read in full. The graph coverage check reported metadata matches and no recorded issues for these paths at generation `2026-10-10T17:55:45Z`; that signal is best-effort, not proof of complete indexing.

Pi integration was checked against installed 1.1.0 `docs/tui.md`, `docs/extensions.md`, `docs/themes.md`, and the bundled `preset.ts` selector example, alongside the local UI design conventions. This is a design/source review only: no implementation, runtime test, screenshot comparison, or visual inspection has been performed.
