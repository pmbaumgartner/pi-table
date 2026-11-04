import {
  type KeybindingHints,
  type ExtensionAPI,
  type Theme,
  type ToolRenderers,
} from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type TableColumn } from "@local/pi-table";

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
  { id: "id", header: "ID", value: row => row.id, width: 4, priority: 1, overflow: "wrap" },
  {
    id: "text",
    header: "Todo",
    value: row => row.text,
    minWidth: 1,
    priority: 2,
    overflow: "wrap",
  },
  {
    id: "done",
    header: "State",
    value: row => (row.done ? "Done" : "Open"),
    width: 5,
    overflow: "wrap",
  },
];
/** Pure view: capped collapsed lines, complete wrapped expansion, no mutations or IO. */
export function todoResultView(
  d: Details | undefined,
  expanded: boolean,
  partial: boolean,
  failed: boolean,
  theme: Theme,
  fallback: string,
  keyHint: KeybindingHints["keyHint"],
): Component {
  const rows = d?.todos ?? [];
  const resultState = failed || d?.error ? "Failed" : partial ? "Updating" : "Done";
  const summary = `Todos list: ${resultState} · ${rows.length} todos · ${rows.filter(row => row.done).length} done`;
  const table = new Table<Todo>({
    rows,
    columns,
    emptyText: "No todos",
    // The budget includes the header; windows never split a wrapped todo.
    ...(expanded ? {} : { window: { offset: 0, maxHeight: 1 + previewLineLimit } }),
    theme: {
      header: text => theme.style(text, { bold: true }),
      border: text => theme.fg("border", text),
      cell: text => theme.fg("toolOutput", text),
    },
  });
  return {
    invalidate: () => table.invalidate(),
    render: available => {
      const width = Math.min(100, available);
      if (width <= 0) return [];
      const line = (text: string) => truncateToWidth(text, width);
      const more = (count: number, unit: "lines" | "todos") =>
        line(
          theme.fg(
            "muted",
            `... (${count} more ${unit}, ${keyHint("app.tools.expand", "to expand")})`,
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
          lines.push(more(errorLines.length - previewLineLimit, "lines"));
      }
      if (d) {
        lines.push(...table.render(width));
        const { end, total } = table.getWindow(width);
        const hidden = table.measure(width).hiddenColumns;
        const notice = hidden.length
          ? `Hidden: ${hidden.map(column => column.header).join(" · ")} · widen to show`
          : undefined;
        if (notice) lines.push(line(theme.fg("muted", notice)));
        if (end < total) lines.push(more(total - end, "todos"));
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
          (action, label) => context.keyHint(action, label),
        );
      },
    };
    return renderers;
  });
}
