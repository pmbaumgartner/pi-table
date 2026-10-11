import type { ExtensionAPI, Theme, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type TableColumn } from "@local/pi-table";
import { hiddenColumnNotice } from "./hidden-columns.js";

// Adapter for the installed Pi examples/extensions/todo.ts list result contract.
// No tool execution, result rewriting, or automatic library registration.
type Todo = { id: number; text: string; done: boolean };
type Details = { action: string; todos: Todo[]; error?: string };
export const previewRowLimit = 5;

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
  { id: "id", header: "ID", value: row => row.id, width: 4, overflow: "ellipsis" },
  {
    id: "text",
    header: "Todo",
    value: row => row.text.replace(/\s+/g, " "),
    minWidth: 1,
    overflow: "ellipsis",
  },
  {
    id: "done",
    header: "Completion",
    value: row => (row.done ? "Done" : "Open"),
    width: 5,
    overflow: "ellipsis",
  },
];
type TodoColumnLayout = {
  readonly columns: readonly TableColumn<Todo>[];
  readonly hiddenLabels: readonly string[];
};
const fullLayout: TodoColumnLayout = { columns, hiddenLabels: [] };
const idTextLayout: TodoColumnLayout = {
  columns: columns.slice(0, 2),
  hiddenLabels: ["Completion"],
};
const textOnlyLayout: TodoColumnLayout = {
  columns: columns.slice(1, 2),
  hiddenLabels: ["ID", "Completion"],
};

/** Readable preview text: 25 terminal cells with all fields, 20 with ID; narrower drops both. */
export function todoColumnLayout(width: number): TodoColumnLayout {
  return width >= 40 ? fullLayout : width >= 28 ? idTextLayout : textOnlyLayout;
}

/** Pure view: fresh per update, bounded single-line rows, no domain mutations or IO. */
export function todoResultView(
  d: Details | undefined,
  expanded: boolean,
  partial: boolean,
  failed: boolean,
  toolCallId: string,
  theme: Theme,
  fallback: string,
): Component {
  const rows = d?.todos ?? [];
  const resultState = failed || d?.error ? "Failed" : partial ? "Updating" : "Done";
  const summary = `Todos list: ${resultState} · ${rows.length} todos · ${rows.filter(row => row.done).length} done`;
  const table = new Table<Todo>({
    rows: rows.slice(0, previewRowLimit),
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
      const line = (text: string) => truncateToWidth(text.replace(/\s+/g, " "), width);
      const lines = [
        line(
          theme.fg(
            resultState === "Failed" ? "error" : partial ? "warning" : "success",
            d ? summary : `Todos list: ${resultState} · counts unavailable`,
          ),
        ),
      ];
      if (!expanded) return lines;
      if (failed || d?.error || !d)
        lines.push(line(d?.error ?? (fallback || "No structured result yet")));
      if (d) {
        const columnLayout = todoColumnLayout(width);
        // Only breakpoint crossings change columns; retain the Table layout cache.
        if (columnLayout !== currentLayout) {
          table.setColumns(columnLayout.columns);
          currentLayout = columnLayout;
        }
        lines.push(...table.render(width));
        const notice = hiddenColumnNotice(columnLayout.hiddenLabels);
        if (notice) lines.push(line(theme.fg("muted", notice)));
        lines.push(
          line(
            `${Math.max(0, rows.length - previewRowLimit)} rows omitted; values shortened; preview only`,
          ),
        );
      }
      lines.push(
        line(
          partial
            ? "Full detail available after final result"
            : "Full rows/values: /table-todo-detail",
        ),
      );
      if (!partial) lines.push(line(`Tool-call ID: ${toolCallId}`));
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
          context.toolCallId,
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
  pi.registerCommand("table-todo-detail", {
    description: "Inspect full todo list result JSON (optional tool-call ID; edits discarded)",
    handler: async (args, ctx) => {
      // Resolve on demand from the current branch, not mutable renderer state.
      const results = ctx.sessionManager.getBranch().flatMap(entry => {
        if (
          entry.type !== "message" ||
          entry.message.role !== "toolResult" ||
          entry.message.toolName !== "todo"
        )
          return [];
        const d = detailsOf(entry.message.details);
        return d?.action === "list" ? [{ id: entry.message.toolCallId, details: d }] : [];
      });
      const result = args.trim() ? results.find(r => r.id === args.trim()) : results.at(-1);
      if (!ctx.hasUI)
        throw new Error(
          "Detail dialog needs TUI/RPC; non-UI consumers have the original todo result content/details.",
        );
      if (!result) {
        ctx.ui.notify("No matching final todo list on this branch", "warning");
        return;
      }
      await ctx.ui.editor(
        `Todo result ${result.id} (edits discarded)`,
        JSON.stringify(result.details, null, 2),
      );
    },
  });
}
