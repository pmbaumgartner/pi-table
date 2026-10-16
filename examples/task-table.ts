import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, type Component } from "@earendil-works/pi-tui";
import type { TableColumn, TableTheme } from "@local/pi-table";
import { Table } from "@local/pi-table";

export type Task = { id: string; name: string; status: string; seconds: number };

/** Read the active Pi host theme at render time; extension invalidation clears cached ANSI. */
export function taskTheme(theme: () => Theme): TableTheme<Task> {
  return {
    header: text => theme().style(text, { bold: true }),
    border: text => theme().fg("border", text),
    cell: (text, { row, columnId }) => {
      // Domain-specific emphasis belongs to the extension, not the table.
      if (columnId !== "status") return text;
      const active = theme();
      switch (row.status) {
        case "Queued":
          return active.fg("muted", text);
        case "Running":
          return active.style(text, { bold: true });
        case "Done":
          return active.fg("success", text);
        default:
          return text;
      }
    },
  };
}

/** Simulated work: immutable rows, two four-second tasks, then a restart. */
export function liveTasks(tick: number): Task[] {
  const elapsed = tick % 12;
  return ["Build", "Tests"].map((name, index) => {
    const seconds = Math.max(0, Math.min(4, elapsed - index * 4));
    return {
      id: name.toLowerCase(),
      name,
      status: elapsed < index * 4 ? "Queued" : seconds < 4 ? "Running" : "Done",
      seconds,
    };
  });
}

export const taskColumnDefinitions: readonly TableColumn<Task>[] = [
  {
    id: "name",
    header: "Task",
    value: row => row.name,
    compare: (a, b) => a.name.localeCompare(b.name),
    minWidth: 8,
    priority: 2,
  },
  {
    id: "status",
    header: "Status",
    value: row => row.status,
    width: 7,
    priority: 1,
    overflow: "ellipsis",
  },
  {
    id: "time",
    header: "Time",
    value: row => `${row.seconds}s`,
    compare: (a, b) => a.seconds - b.seconds,
    width: 4,
    align: "right",
    overflow: "ellipsis",
  },
];
/** Extension-owned reading width; pass available component width after any insets. */
export const taskReadingWidth = 100;
export function taskViewportWidth(availableWidth: number): number {
  return Math.min(availableWidth, taskReadingWidth);
}

/** Shared task-table example; the core still enforces every supplied minimum. */
export function createTaskTable(theme?: TableTheme<Task> | (() => Theme)): Table<Task> {
  return new Table<Task>({
    theme: typeof theme === "function" ? taskTheme(theme) : (theme ?? {}),
    columns: taskColumnDefinitions,
    expand: true,
    rows: liveTasks(0),
  });
}

/** Mount this view, but keep updating rows on the underlying Table. */
export function taskTableView(table: Table<Task>, theme?: () => Theme): Component {
  return {
    render: availableWidth => {
      const width = taskViewportWidth(availableWidth);
      const lines = table.render(width);
      const hidden = table.measure(width).hiddenColumns;
      const notice = hidden.length
        ? `Hidden: ${hidden.map(column => column.header).join(" · ")} · widen to show`
        : undefined;
      if (notice && width > 0)
        lines.push(truncateToWidth(theme ? theme().fg("muted", notice) : notice, width));
      return lines;
    },
    invalidate: () => table.invalidate(),
  };
}
