import {
  keyHint,
  type ExtensionAPI,
  type Theme,
  type ToolRenderers,
} from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type TableColumn } from "@local/pi-table";
import { hiddenColumnNotice } from "./hidden-columns.js";

// Adapter for the installed Pi examples/extensions/todo.ts list result contract.
// No tool execution, result rewriting, or automatic library registration.
type Todo = { id: number; text: string; done: boolean };
type Details = { action: string; todos: Todo[]; error?: string };
export const previewLineLimit = 5;

function detailsOf(value: unknown): Details | undefined {
  if (!value || typeof value !== "object") return undefined;
  const d = value as Details;
  return typeof d.action === "string" &&
    (d.error === undefined || typeof d.error === "string") &&
    Array.isArray(d.todos) &&
    d.todos.every(
      row =>
        row &&
        typeof row.id === "number" &&
        typeof row.text === "string" &&
        typeof row.done === "boolean",
    )
    ? d
    : undefined;
}

const columns: readonly TableColumn<Todo>[] = [
  { id: "id", header: "ID", value: row => row.id, width: 4, overflow: "wrap" },
  { id: "text", header: "Todo", value: row => row.text, minWidth: 1, overflow: "wrap" },
  {
    id: "done",
    header: "State",
    value: row => (row.done ? "Done" : "Open"),
    width: 5,
    overflow: "wrap",
  },
];
type TodoColumnLayout = {
  readonly columns: readonly TableColumn<Todo>[];
  readonly hiddenLabels: readonly string[];
};
const fullLayout: TodoColumnLayout = { columns, hiddenLabels: [] };
const idTextLayout: TodoColumnLayout = {
  columns: columns.slice(0, 2),
  hiddenLabels: ["State"],
};
const textOnlyLayout: TodoColumnLayout = {
  columns: columns.slice(1, 2),
  hiddenLabels: ["ID", "State"],
};

/** Readable collapsed preview: 25 text cells with all fields, 20 with ID. */
export function todoColumnLayout(width: number): TodoColumnLayout {
  return width >= 40 ? fullLayout : width >= 28 ? idTextLayout : textOnlyLayout;
}

/** Pure view: capped collapsed lines, complete wrapped expansion, no mutations or IO. */
export function todoResultView(
  d: Details | undefined,
  expanded: boolean,
  partial: boolean,
  failed: boolean,
  theme: Theme,
  fallback: string,
): Component {
  const rows = d?.todos ?? [];
  const resultState = failed || d?.error ? "Failed" : partial ? "Updating" : "Done";
  const summary = `Todos list: ${resultState} · ${rows.length} todos · ${rows.filter(row => row.done).length} done`;
  const table = new Table<Todo>({
    rows,
    columns,
    expand: true,
    emptyText: "No todos",
    theme: {
      header: text => theme.fg("muted", text),
      cell: text => theme.fg("toolOutput", text),
    },
  });
  let currentLayout = fullLayout;
  return {
    invalidate: () => table.invalidate(),
    render: available => {
      const width = Math.min(100, available);
      if (width <= 0) return [];
      const line = (text: string) => truncateToWidth(text, width);
      const moreLines = (count: number) =>
        line(
          theme.fg(
            "muted",
            `... (${count} more lines, ${keyHint("app.tools.expand", "to expand")})`,
          ),
        );
      const lines = [
        line(
          theme.fg(
            resultState === "Failed" ? "error" : partial ? "warning" : "success",
            d ? summary : `Todos list: ${resultState} · counts unavailable`,
          ),
        ),
      ];
      if (failed || d?.error || !d) {
        const errorLines = new Text(
          d?.error ?? (fallback || "No structured result yet"),
          0,
          0,
        ).render(width);
        lines.push(...(expanded ? errorLines : errorLines.slice(0, previewLineLimit)));
        if (!expanded && errorLines.length > previewLineLimit)
          lines.push(moreLines(errorLines.length - previewLineLimit));
      }
      if (d) {
        const columnLayout = expanded ? fullLayout : todoColumnLayout(width);
        // Only breakpoint crossings change columns; retain the Table layout cache.
        if (columnLayout !== currentLayout) {
          table.setColumns(columnLayout.columns);
          currentLayout = columnLayout;
        }
        const tableLines = table.render(width);
        // Keep the header plus bounded physical lines, even for one long todo.
        const limit = 1 + previewLineLimit;
        lines.push(...(expanded ? tableLines : tableLines.slice(0, limit)));
        const notice = hiddenColumnNotice(columnLayout.hiddenLabels);
        if (notice) lines.push(line(theme.fg("muted", notice)));
        if (!expanded && tableLines.length > limit)
          lines.push(moreLines(tableLines.length - limit));
      }
      return lines;
    },
  };
}

export default function (pi: ExtensionAPI) {
  pi.registerToolRenderer((name, next) => {
    const existing = next();
    if (name !== "todo") return existing;
    const renderers: ToolRenderers = {
      ...existing,
      renderShell: "default",
      renderResult(result, options, theme, context) {
        const d = detailsOf(result.details);
        if (
          d?.action !== "list" &&
          (context.args as { action?: string } | undefined)?.action !== "list"
        ) {
          return (
            existing?.renderResult?.(result, options, theme, context) ??
            new Text(
              result.content
                .filter(c => c.type === "text")
                .map(c => c.text)
                .join("\n"),
              0,
              0,
            )
          );
        }
        return todoResultView(
          d,
          options.expanded,
          options.isPartial,
          context.isError,
          theme,
          result.content
            .filter(c => c.type === "text")
            .map(c => c.text)
            .join("\n"),
        );
      },
    };
    return renderers;
  });
}
