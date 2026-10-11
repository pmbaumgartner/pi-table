import type { ExtensionAPI, Theme, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type TableColumn } from "@local/pi-table";
import { hiddenColumnNotice } from "./hidden-columns.js";

// Adapter for the installed Pi examples/extensions/todo.ts list result contract.
// No tool execution, result rewriting, or automatic library registration.
type Todo = { id: number; text: string; done: boolean };
type Details = { action: string; todos: Todo[]; error?: string };
export const previewRows = 5;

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
    header: "State",
    value: row => (row.done ? "Done" : "Open"),
    width: 5,
    overflow: "ellipsis",
  },
];
type TodoColumnTier = {
  readonly columns: readonly TableColumn<Todo>[];
  readonly hiddenLabels: readonly string[];
};
const fullTier: TodoColumnTier = { columns, hiddenLabels: [] };
const compactTier: TodoColumnTier = {
  columns: columns.slice(0, 2),
  hiddenLabels: ["State"],
};
const narrowTier: TodoColumnTier = {
  columns: columns.slice(1, 2),
  hiddenLabels: ["ID", "State"],
};

/** Readable preview text: 25 cells with all fields, 20 with ID; narrower drops both. */
export function todoColumns(width: number): TodoColumnTier {
  return width >= 40 ? fullTier : width >= 28 ? compactTier : narrowTier;
}

/** Pure view: fresh per update, bounded single-line rows, no domain mutations or IO. */
export function todoResultView(
  d: Details | undefined,
  expanded: boolean,
  partial: boolean,
  failed: boolean,
  callId: string,
  theme: Theme,
  fallback: string,
): Component {
  const rows = d?.todos ?? [];
  const state = failed || d?.error ? "Failed" : partial ? "Updating" : "Done";
  const summary = `Todos list: ${state} · ${rows.length} todos · ${rows.filter(row => row.done).length} done`;
  const table = new Table<Todo>({
    rows: rows.slice(0, previewRows),
    columns,
    expand: true,
    emptyText: "No todos",
    theme: {
      header: text => theme.fg("muted", text),
      cell: text => theme.fg("toolOutput", text),
    },
  });
  let currentTier = fullTier;
  return {
    invalidate: () => table.invalidate(),
    render: available => {
      const width = Math.min(100, available);
      if (width <= 0) return [];
      const line = (text: string) => truncateToWidth(text.replace(/\s+/g, " "), width);
      const lines = [
        line(
          theme.fg(
            state === "Failed" ? "error" : partial ? "warning" : "success",
            d ? summary : `Todos list: ${state} · counts unavailable`,
          ),
        ),
      ];
      if (!expanded) return lines;
      if (failed || d?.error || !d)
        lines.push(line(d?.error ?? (fallback || "No structured result yet")));
      if (d) {
        const tier = todoColumns(width);
        // Only breakpoint crossings change columns; retain the Table layout cache.
        if (tier !== currentTier) {
          table.setColumns(tier.columns);
          currentTier = tier;
        }
        lines.push(...table.render(width));
        const notice = hiddenColumnNotice(tier.hiddenLabels);
        if (notice) lines.push(line(theme.fg("muted", notice)));
        lines.push(
          line(
            `${Math.max(0, rows.length - previewRows)} rows omitted; values shortened; preview only`,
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
      if (!partial) lines.push(line(`Result ID: ${callId}`));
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
    description: "Inspect full todo list result JSON (optional result ID; edits discarded)",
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
