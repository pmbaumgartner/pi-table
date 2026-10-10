import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TableTheme } from "@local/pi-table";
import { Table } from "@local/pi-table";

export type Task = { name: string; status: string; seconds: number };

/** Read the active theme at render time; host invalidation clears cached ANSI. */
export function taskTheme(theme: () => Theme): TableTheme<Task> {
  return {
    header: text => theme().style(text, { fg: "accent", bold: true }),
    border: text => theme().fg("border", text),
    cell: (text, { row, columnId }) => {
      // Domain-specific emphasis belongs to the consumer, not the table.
      if (columnId !== "status") return text;
      const active = theme();
      switch (row.status) {
        case "Queued": return active.fg("muted", text);
        case "Running": return active.style(text, { fg: "accent", bold: true });
        case "Done": return active.fg("success", text);
        default: return text;
      }
    },
  };
}

/** Simulated work: immutable rows, two four-second tasks, then a restart. */
export function liveTasks(tick: number): Task[] {
  const elapsed = tick % 12;
  return ["Build", "Tests"].map((name, index) => {
    const seconds = Math.max(0, Math.min(4, elapsed - index * 4));
    return { name, status: elapsed < index * 4 ? "Queued" : seconds < 4 ? "Running" : "Done", seconds };
  });
}

/** Shared fixed-width fixture for the widget and custom-screen consumers. */
export function createTaskTable(theme?: TableTheme<Task> | (() => Theme)): Table<Task> {
  return new Table<Task>({
    theme: typeof theme === "function" ? taskTheme(theme) : theme ?? {},
    columns: [
      { id: "name", header: "Task", value: row => row.name, width: 20 },
      { id: "status", header: "Status", value: row => row.status, width: 12 },
      { id: "time", header: "Time", value: row => `${row.seconds}s`, width: 8, align: "right" },
    ],
    rows: liveTasks(0),
  });
}
