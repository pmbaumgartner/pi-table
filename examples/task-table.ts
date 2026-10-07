import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TableTheme } from "@local/pi-table";
import { Table } from "@local/pi-table";

type Task = { name: string; status: string; seconds: number };

/** Shared fixed-width fixture for the widget and custom-screen consumers. */
export function createTaskTable(theme?: TableTheme<Task> | (() => Theme)): Table<Task> {
  return new Table<Task>({
    theme: typeof theme === "function" ? {
      header: text => theme().style(text, { fg: "accent", bold: true }),
      border: text => theme().fg("border", text),
      cell: (text, { row }) => theme().style(text, {
        fg: row.status === "Running" ? "success" : "muted",
        bg: row.status === "Running" ? "toolSuccessBg" : "toolPendingBg",
      }),
    } : theme ?? {},
    columns: [
      { id: "name", header: "Task", value: row => row.name, width: 20 },
      { id: "status", header: "Status", value: row => row.status, width: 12 },
      { id: "time", header: "Time", value: row => `${row.seconds}s`, width: 8, align: "right" },
    ],
    rows: [
      { name: "Build", status: "Running", seconds: 12 },
      { name: "Tests", status: "Queued", seconds: 0 },
    ],
  });
}
