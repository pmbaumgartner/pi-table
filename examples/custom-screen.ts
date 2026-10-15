import {
  DynamicBorder,
  getSelectListTheme,
  rawKeyHint,
  type ExtensionAPI,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  getKeybindings,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type TUI,
} from "@earendil-works/pi-tui";
import { SelectTable, sortRows } from "@local/pi-table";
import {
  taskColumnDefinitions,
  taskColumnLayout,
  taskReadingWidth,
  taskTheme,
  taskViewportWidth,
  type Task,
} from "./task-table.js";
import { hiddenColumnNotice } from "./hidden-columns.js";

export function screenTasks(): Task[] {
  return Array.from({ length: 24 }, (_, index) => ({
    id: `task-${index + 1}`,
    name: `Task ${String(index + 1).padStart(2, "0")}`,
    status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
    seconds: (index * 7) % 31,
  }));
}

/** A fixed-size picker: SelectTable owns navigation; the extension owns sorting and closing. */
export function createTaskPicker(
  tui: Pick<TUI, "requestRender">,
  theme: () => Theme,
  done: (task: Task | undefined) => void,
  initialRows: readonly Task[] = screenTasks(),
) {
  let closed = false;
  let rows = initialRows;
  let descending = false;
  let currentLayout = taskColumnLayout(80);
  const finish = (task: Task | undefined) => {
    if (closed) return;
    closed = true;
    done(task);
  };
  const table = new SelectTable<Task>({
    columns: currentLayout.columns,
    rows,
    expand: true,
    maxVisible: 5,
    getRowId: row => row.id,
    theme: taskTheme(theme),
    // Resolve the host's current theme, including after theme replacement/invalidation.
    selectTheme: {
      selectedPrefix: text => getSelectListTheme().selectedPrefix(text),
      selectedText: text => getSelectListTheme().selectedText(text),
      description: text => getSelectListTheme().description(text),
      scrollInfo: text => getSelectListTheme().scrollInfo(text),
      noMatch: text => getSelectListTheme().noMatch(text),
    },
    onSelect: row => finish(row),
    onCancel: () => finish(undefined),
  });
  const boundary = new DynamicBorder(text => theme().fg("border", text));
  const selectActions = [
    "tui.select.up",
    "tui.select.down",
    "tui.select.pageUp",
    "tui.select.pageDown",
    "tui.select.confirm",
    "tui.select.cancel",
  ] as const;
  const canSort = () =>
    rows.length > 1 && !selectActions.some(action => getKeybindings().matches("s", action));
  const updateRows = (next: readonly Task[]) => {
    if (closed) return;
    rows = next;
    table.setRows(
      descending
        ? sortRows(rows, taskColumnDefinitions, { columnId: "name", direction: "descending" })
        : rows,
    );
    tui.requestRender();
  };
  return {
    get focused() {
      return table.focused;
    },
    set focused(value: boolean) {
      if (!closed) table.focused = value;
    },
    updateRows,
    render(availableWidth: number) {
      const width = taskViewportWidth(availableWidth);
      if (width <= 0) return [];
      const layout = taskColumnLayout(width);
      if (layout !== currentLayout) {
        table.setColumns(layout.columns);
        currentLayout = layout;
      }
      const state = table.getNavigationState();
      const controls: string[] = [];
      const hint = (action: (typeof selectActions)[number], label: string) => {
        const keys = getKeybindings().getKeys(action);
        if (keys.length) controls.push(rawKeyHint(keys.join("/"), label));
      };
      if (table.focused && !closed) {
        hint("tui.select.cancel", "close");
        if (state.canConfirm) hint("tui.select.confirm", "choose");
        if (state.canMoveUp) hint("tui.select.up", "previous");
        if (state.canMoveDown) hint("tui.select.down", "next");
        if (state.canPageUp) hint("tui.select.pageUp", "page up");
        if (state.canPageDown) hint("tui.select.pageDown", "page down");
        if (canSort())
          controls.push(rawKeyHint("s", descending ? "task order" : "sort descending"));
      }
      let footer = truncateToWidth(controls[0] ?? "", width);
      for (const control of controls.slice(1)) {
        if (visibleWidth(`${footer}  ${control}`) <= width) footer += `  ${control}`;
      }
      const notice = hiddenColumnNotice(layout.hiddenLabels);
      return [
        ...boundary.render(width),
        truncateToWidth(
          theme().style(`Task picker · ${descending ? "task descending" : "task order"}`, {
            fg: "accent",
            bold: true,
          }),
          width,
        ),
        ...table.render(width),
        ...(notice ? [truncateToWidth(theme().fg("muted", notice), width)] : []),
        footer,
        ...boundary.render(width),
      ];
    },
    invalidate() {
      if (!closed) table.invalidate();
    },
    handleInput(data: string) {
      if (closed) return;
      if (table.focused && canSort() && matchesKey(data, "s")) {
        descending = !descending;
        updateRows(rows); // setRows preserves the selected task ID through reordering.
      } else {
        table.handleInput(data);
        tui.requestRender();
      }
    },
    dispose() {
      closed = true;
    },
  };
}

export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Choose one of 24 tasks with row scrolling and sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-screen needs the terminal UI", "warning");
        return;
      }
      const chosen = await ctx.ui.custom<Task | undefined>(
        (tui, _theme, _bindings, done) => createTaskPicker(tui, () => ctx.ui.theme, done),
        {
          overlay: true,
          overlayOptions: {
            width: taskReadingWidth,
            margin: { top: 1, bottom: 1, left: 2, right: 2 },
            anchor: "center",
          },
        },
      );
      if (chosen) ctx.ui.notify(`Chose ${chosen.name}`, "info");
    },
  });
}
