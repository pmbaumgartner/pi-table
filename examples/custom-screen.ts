import {
  DynamicBorder,
  rawKeyHint,
  type ExtensionAPI,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type KeybindingsManager,
  type TUI,
} from "@earendil-works/pi-tui";
import {
  RowSelectionController,
  sortRows,
  type RowSortOptions,
  type SelectedRow,
} from "@local/pi-table";
import {
  createTaskTable,
  taskColumnLayout,
  taskColumnDefinitions,
  taskReadingWidth,
  taskViewportWidth,
  type Task,
} from "./task-table.js";
import { fitTablePages, type TablePage } from "./height-paging.js";
import { hiddenColumnNotice } from "./hidden-columns.js";

const screenMargin = { top: 1, bottom: 1, left: 2, right: 2 };
const screenWidth = (columns: number) => taskViewportWidth(Math.max(1, columns - 4));
const screenHeight = (rows: number) => Math.max(1, rows - 2);
// Two Pi host boundary lines, a caption and a controls line; excludes the hidden-column notice.
const screenOverheadHeight = 4;

export function screenTasks(): Task[] {
  return Array.from({ length: 24 }, (_, index) => ({
    id: `task-${index + 1}`,
    name: `Task ${String(index + 1).padStart(2, "0")}${index === 6 ? "\nMultiline task detail" : ""}`,
    status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
    seconds: (index * 7) % 31,
  }));
}

/** Example-local seam: replacement/filtering is extension-owned, never a render effect. */
export function createTaskPicker(
  tui: Pick<TUI, "terminal" | "requestRender">,
  theme: () => Theme,
  keybindings: KeybindingsManager,
  done: ((task: Task | undefined) => void) | undefined,
  initialRows: readonly Task[] = screenTasks(),
  canChooseTask: (task: Task) => boolean = () => true,
  table = createTaskTable(theme),
) {
  // Both tables share sizing and live theme configuration; only present writes the display.
  const probe = createTaskTable(theme);
  probe.setSelection({ rowIndex: null, focused: true }); // Reserve the same gutter as the displayed slice.
  const selection = new RowSelectionController({
    rows: initialRows,
    getRowId: (row: Task) => row.id,
  });
  let rows = initialRows;
  let ordered = initialRows;
  let page = 0;
  let pages: TablePage[] = [];
  let currentLayout: ReturnType<typeof taskColumnLayout> | undefined;
  let closed = false;
  let focused = true;
  let width = screenWidth(tui.terminal.columns);
  let height = screenHeight(tui.terminal.rows);
  let lines: string[] = [];
  let visible = false;
  const sorts: readonly { label: string; sort?: RowSortOptions }[] = [
    { label: "task order" },
    { label: "task ascending", sort: { columnId: "name", direction: "ascending" } },
    { label: "task descending", sort: { columnId: "name", direction: "descending" } },
    { label: "time ascending", sort: { columnId: "time", direction: "ascending" } },
    { label: "time descending", sort: { columnId: "time", direction: "descending" } },
  ];
  let sortIndex = 0;
  const hint = (action: Parameters<KeybindingsManager["getKeys"]>[0], label: string) =>
    rawKeyHint(keybindings.getKeys(action).join("/"), label);
  const closeHint = () => hint("tui.select.cancel", "close");
  const sortShortcutAvailable = !(
    [
      "tui.select.up",
      "tui.select.down",
      "tui.select.confirm",
      "tui.select.cancel",
      "tui.select.pageUp",
      "tui.select.pageDown",
    ] as const
  ).some(action => keybindings.matches("s", action));
  const boundary = new DynamicBorder(text => theme().fg("border", text));
  const canConfirmSelection = (selected: SelectedRow<Task> | null) =>
    Boolean(
      done &&
      focused &&
      visible &&
      selected &&
      canChooseTask(selected.row) &&
      pages[page] &&
      selected.rowIndex >= pages[page]!.start &&
      selected.rowIndex < pages[page]!.end,
    );

  // Keep a body/fallback line and screen overhead before spending a line on a hidden-column notice.
  const hiddenColumnNoticeText = () =>
    height >= screenOverheadHeight + 2 && currentLayout
      ? hiddenColumnNotice(currentLayout.hiddenLabels)
      : undefined;
  const tableBudget = () => height - screenOverheadHeight - (hiddenColumnNoticeText() ? 1 : 0);

  const present = () => {
    const selected = selection.getSelected();
    if (selected)
      page = pages.findIndex(
        candidate => selected.rowIndex >= candidate.start && selected.rowIndex < candidate.end,
      );
    page = pages.length ? Math.max(0, Math.min(page, pages.length - 1)) : 0;
    const slice = pages[page];
    table.setRows(slice ? ordered.slice(slice.start, slice.end) : []);
    table.setSelection({
      rowIndex: selected && slice ? selected.rowIndex - slice.start : null,
      focused,
    });
    const budget = tableBudget();
    const measured = table.measure(width);
    visible = Boolean(
      slice?.fits && measured.status === "ready" && measured.height <= budget && budget >= 1,
    );
    let controls = truncateToWidth(closeHint(), width);
    const extras: string[] = [];
    if (canConfirmSelection(selected)) extras.push(hint("tui.select.confirm", "choose"));
    if (focused && ordered.length) {
      if (!selected || selected.rowIndex > 0) extras.push(hint("tui.select.up", "previous row"));
      if (!selected || selected.rowIndex < ordered.length - 1)
        extras.push(hint("tui.select.down", "next row"));
    }
    if (focused && sortShortcutAvailable)
      extras.push(rawKeyHint("s", `sort: ${sorts[(sortIndex + 1) % sorts.length]!.label}`));
    if (focused && page > 0) extras.push(hint("tui.select.pageUp", "previous page"));
    if (focused && page < pages.length - 1) extras.push(hint("tui.select.pageDown", "next page"));
    for (const item of extras)
      if (visibleWidth(`${controls}  ${item}`) <= width) controls += `  ${item}`;
    if (!Number.isSafeInteger(height)) {
      lines = [truncateToWidth(`${closeHint()}  Pi host height unavailable`, width)];
      return;
    }
    if (budget < 1) {
      lines = [truncateToWidth(closeHint(), width)];
      if (height >= 2) lines.push(truncateToWidth("Resize to view tasks", width));
      return;
    }
    const caption = theme().style(
      `${sorts[sortIndex]!.label}${pages.length ? ` · page ${page + 1}/${pages.length}` : ""} · Task picker`,
      { fg: "accent", bold: true },
    );
    const body = !pages.length
      ? [truncateToWidth("No tasks; close or await a data update", width)]
      : visible
        ? table.render(width)
        : [truncateToWidth("Row cannot fit; resize or navigate", width)];
    lines = [
      ...boundary.render(width),
      truncateToWidth(caption, width),
      ...body,
      ...(hiddenColumnNoticeText()
        ? [truncateToWidth(theme().fg("muted", hiddenColumnNoticeText()!), width)]
        : []),
      controls,
      ...boundary.render(width),
    ];
  };
  const refit = () => {
    const columnLayout = taskColumnLayout(width);
    if (columnLayout !== currentLayout) {
      table.setColumns(columnLayout.columns);
      probe.setColumns(columnLayout.columns);
      currentLayout = columnLayout;
    }
    pages = fitTablePages(
      probe,
      ordered,
      width,
      Number.isSafeInteger(height) ? Math.max(0, tableBudget()) : 0,
    );
    present();
  };
  const updateRows = (next: readonly Task[]) => {
    if (closed) return;
    const sort = sorts[sortIndex]!.sort;
    const nextOrdered = sort ? sortRows(next, taskColumnDefinitions, sort) : next;
    selection.setRows(nextOrdered); // No callbacks: reconcile and present as one batch.
    rows = next;
    ordered = nextOrdered;
    refit();
    tui.requestRender();
  };
  selection.first(); // Deliberate entry selection before the first presentation.
  refit();
  return {
    get focused() {
      return focused;
    },
    set focused(next: boolean) {
      if (!closed && focused !== next) {
        focused = next;
        present();
      }
    },
    render: () => lines.slice(),
    updateRows,
    prepareViewport: (columns: number, rows: number) => {
      const w = screenWidth(columns),
        h = screenHeight(rows);
      if (closed || (width === w && Object.is(height, h))) return;
      width = w;
      height = h;
      refit();
      tui.requestRender();
    },
    invalidate: () => {
      if (!closed) {
        table.invalidate();
        present();
      }
    },
    handleInput: (data: string) => {
      if (closed) return;
      if (keybindings.matches(data, "tui.select.cancel")) {
        closed = true;
        done?.(undefined);
        return;
      }
      if (!focused) return;
      if (keybindings.matches(data, "tui.select.confirm")) {
        const selected = selection.getSelected(); // One action-target snapshot.
        if (canConfirmSelection(selected)) {
          closed = true;
          done!(selected!.row);
        }
        return;
      }
      if (keybindings.matches(data, "tui.select.up")) selection.move("previous");
      else if (keybindings.matches(data, "tui.select.down")) selection.move("next");
      else if (keybindings.matches(data, "tui.select.pageUp")) {
        if (page > 0) selection.select(ordered[pages[page - 1]!.start]!.id);
      } else if (keybindings.matches(data, "tui.select.pageDown")) {
        if (page < pages.length - 1) selection.select(ordered[pages[page + 1]!.start]!.id);
      } else if (matchesKey(data, "s")) {
        sortIndex = (sortIndex + 1) % sorts.length;
        updateRows(rows);
        return;
      } else return;
      present();
      tui.requestRender();
    },
    dispose: () => {
      closed = true;
    },
  };
}

export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Choose one of 24 tasks with row navigation, paging and sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-screen needs the terminal UI", "warning");
        return;
      }
      let prepareViewport: (width: number, height: number) => void = () => {};
      const chosen = await ctx.ui.custom<Task | undefined>(
        (tui, _theme, bindings, done) => {
          const picker = createTaskPicker(tui, () => ctx.ui.theme, bindings, done);
          prepareViewport = picker.prepareViewport;
          return picker;
        },
        {
          overlay: true,
          overlayOptions: {
            width: taskReadingWidth,
            maxHeight: "100%",
            margin: screenMargin,
            anchor: "center",
            visible: (width, height) => {
              prepareViewport(width, height);
              return true;
            },
          },
        },
      );
      if (chosen) ctx.ui.notify(`Chose ${chosen.name}`, "info");
    },
  });
}
