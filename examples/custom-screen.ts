import {
  DynamicBorder,
  getSelectListTheme,
  rawKeyHint,
  type ExtensionAPI,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  Input,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type KeybindingsManager,
  type TUI,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import { SelectTable, sortRows } from "@pmbaumgartner/pi-table";
import { taskColumnDefinitions, taskTheme, type Task } from "./task-table.js";

export function screenTasks(): Task[] {
  return Array.from({ length: 24 }, (_, index) => ({
    id: `task-${index + 1}`,
    name: `Task ${String(index + 1).padStart(2, "0")}`,
    status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
    seconds: (index * 7) % 31,
  }));
}

/**
 * SelectTable owns selection and filtering; the screen composes Pi input and framing.
 * Type to filter task names and statuses. Backspace edits, escape clears a nonempty
 * filter before closing, ctrl+c cancels, and ctrl+s toggles sorting (unless bound to a
 * selection action). fill: true keeps the centred panel height stable while filtering;
 * very short terminals show a resize/cancel view instead of an invisible selection.
 * Mouse events are translated into the table's last-rendered region; outside hits are rejected.
 */
export function createTaskPicker(
  tui: Pick<TUI, "requestRender"> & { terminal?: { rows: number } },
  theme: () => Theme,
  // Pi's injected manager: the user's bindings drive both input and the displayed hints.
  keybindings: KeybindingsManager,
  done: (task: Task | undefined) => void,
  initialRows: readonly Task[] = screenTasks(),
) {
  let closed = false;
  let tableRegion: { x: number; y: number; width: number; height: number } | undefined;
  let rows = initialRows;
  let descending = false;
  const input = new Input({ prompt: "Filter: ", placeholder: "type to filter" });
  input.focused = true;
  const columns = () =>
    taskColumnDefinitions.map(column => ({
      ...column,
      header: column.id === "name" ? `Task ${descending ? "↓" : "↑"}` : column.header,
    }));
  const finish = (task: Task | undefined) => {
    if (closed) return;
    closed = true;
    done(task);
  };
  const table = new SelectTable<Task>({
    columns: columns(),
    rows: sortRows(rows, taskColumnDefinitions, { columnId: "name", direction: "ascending" }),
    maxVisible: 5,
    fill: true,
    getRowId: row => row.id,
    keybindings,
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
    rows.length > 1 && !selectActions.some(action => keybindings.matches("\x13", action));
  const applyFilter = () => {
    const query = input.getValue().trim().toLocaleLowerCase();
    table.setFilter(
      query ? row => `${row.name} ${row.status}`.toLocaleLowerCase().includes(query) : undefined,
    );
  };
  const updateRows = (next: readonly Task[]) => {
    if (closed) return;
    rows = next;
    table.setRows(
      sortRows(rows, taskColumnDefinitions, {
        columnId: "name",
        direction: descending ? "descending" : "ascending",
      }),
    );
    tui.requestRender();
  };
  return {
    capturesViewportInput: table.capturesViewportInput,
    get focused() {
      return table.focused;
    },
    set focused(value: boolean) {
      if (!closed) {
        table.focused = value;
        input.focused = value;
      }
    },
    updateRows,
    render(width: number) {
      tableRegion = undefined;
      if (closed || width <= 0) return [];
      const contentWidth = Math.max(0, width - 1);
      if ((tui.terminal?.rows ?? 20) < 14) {
        const keys = keybindings.getKeys("tui.select.cancel");
        return [
          truncateToWidth(" Task picker · enlarge terminal", width),
          truncateToWidth(" " + rawKeyHint(keys.join("/"), "cancel"), width),
        ].slice(0, Math.max(0, (tui.terminal?.rows ?? 20) - 2));
      }
      const hidden = table.measure(contentWidth).hiddenColumns;
      const notice = hidden.length
        ? [
            " " +
              truncateToWidth(
                theme().fg(
                  "muted",
                  `Hidden: ${hidden.map(column => column.header).join(" · ")} · widen to show`,
                ),
                contentWidth,
              ),
          ]
        : [];
      const heading = [
        ...boundary.render(width),
        "",
        " " +
          truncateToWidth(
            theme().style(
              `Task picker · ${table.getPosition().position}/${table.getPosition().total} · task ${descending ? "descending" : "ascending"}`,
              { fg: "accent", bold: true },
            ),
            contentWidth,
          ),
        "",
        ...input.render(contentWidth).map(line => " " + line),
      ];
      const ending = (footer: string) => ["", " " + footer, "", ...boundary.render(width)];
      // Only screen-owned lines and the two host margins are reserved here.
      table.setMaxHeight(
        Math.max(
          0,
          (tui.terminal?.rows ?? 20) - 2 - heading.length - notice.length - ending("").length,
        ),
      );
      const tableLines = table.render(contentWidth);
      if (contentWidth > 0 && tableLines.length > 0) {
        tableRegion = { x: 1, y: heading.length, width: contentWidth, height: tableLines.length };
      }
      const state = table.getNavigationState();
      const controls: { text: string; priority: number }[] = [];
      const hint = (action: (typeof selectActions)[number], label: string, priority: number) => {
        const keys = keybindings.getKeys(action);
        if (keys.length) controls.push({ text: rawKeyHint(keys.join("/"), label), priority });
      };
      if (table.focused && !closed) {
        if (state.canMoveUp || state.canMoveDown) {
          const keys = [
            ...keybindings.getKeys("tui.select.up"),
            ...keybindings.getKeys("tui.select.down"),
          ];
          if (keys.length)
            controls.push({
              text: rawKeyHint(keys.join("/").replace("up/down", "↑↓"), "navigate"),
              priority: 2,
            });
        }
        if (canSort()) controls.push({ text: rawKeyHint("ctrl+s", "sort"), priority: 0 });
        if (state.canConfirm) hint("tui.select.confirm", "select", 3);
        if (input.getValue() && keybindings.matches("\x1b", "tui.select.cancel")) {
          controls.push({ text: rawKeyHint("escape", "clear"), priority: 1 });
          const cancelKeys = keybindings
            .getKeys("tui.select.cancel")
            .filter(key => key !== "escape");
          if (cancelKeys.length)
            controls.push({ text: rawKeyHint(cancelKeys.join("/"), "cancel"), priority: 4 });
        } else hint("tui.select.cancel", "cancel", 4);
      }
      // Keep cancel and confirm before navigation when space is tight, but display in Pi order.
      const retained = controls.slice();
      const hintText = () => retained.map(control => control.text).join("  ");
      while (retained.length > 1 && visibleWidth(hintText()) > contentWidth) {
        const lowest = Math.min(...retained.map(control => control.priority));
        retained.splice(
          retained.findIndex(control => control.priority === lowest),
          1,
        );
      }
      const footer = truncateToWidth(hintText(), contentWidth);
      return [...heading, ...tableLines.map(line => " " + line), ...notice, ...ending(footer)];
    },
    invalidate() {
      if (!closed) table.invalidate();
    },
    handleMouse(event: TuiMouseEvent) {
      const region = tableRegion;
      if (closed || (tui.terminal?.rows ?? 20) < 14 || !region) return;
      if (
        event.x < region.x ||
        event.x >= region.x + region.width ||
        event.y < region.y ||
        event.y >= region.y + region.height
      )
        return;
      return table.handleMouse({
        ...event,
        x: event.x - region.x,
        y: event.y - region.y,
        width: region.width,
        height: region.height,
      });
    },
    handleInput(data: string) {
      if (closed || !table.focused) return;
      if ((tui.terminal?.rows ?? 20) < 14) {
        if (keybindings.matches(data, "tui.select.cancel")) finish(undefined);
        return;
      }
      if (selectActions.some(action => keybindings.matches(data, action))) {
        if (
          keybindings.matches(data, "tui.select.cancel") &&
          matchesKey(data, "escape") &&
          input.getValue()
        ) {
          input.setValue("");
          applyFilter();
        } else table.handleInput(data);
      } else if (canSort() && matchesKey(data, "ctrl+s")) {
        descending = !descending;
        table.setColumns(columns());
        updateRows(rows); // setRows preserves the selected task ID through reordering.
      } else {
        input.focused = table.focused;
        input.handleInput(data);
        applyFilter();
      }
      tui.requestRender();
    },
    dispose() {
      tableRegion = undefined;
      closed = true;
    },
  };
}

export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Choose one of 24 tasks with filtering, row scrolling and ctrl+s sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-screen needs the terminal UI", "warning");
        return;
      }
      const chosen = await ctx.ui.custom<Task | undefined>(
        (tui, _theme, keybindings, done) =>
          createTaskPicker(tui, () => ctx.ui.theme, keybindings, done),
        {
          overlay: true,
          overlayOptions: {
            width: 100,
            margin: { top: 1, bottom: 1, left: 2, right: 2 },
            anchor: "center",
          },
        },
      );
      if (chosen) ctx.ui.notify(`Chose ${chosen.name}`, "info");
    },
  });
}
