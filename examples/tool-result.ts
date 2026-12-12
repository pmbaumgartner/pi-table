import {
  type KeybindingHints,
  type ExtensionAPI,
  type Theme,
  type ToolRenderers,
} from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type TableColumn, type TableTheme } from "@pmbaumgartner/pi-table";

// Restyles list results of Pi's examples/extensions/todo.ts as a table; other actions
// and tools keep their existing renderer. No tool execution or result rewriting: the
// model still receives the todo tool's full text, so non-TUI modes stay useful.
// Run from a checkout (consumer projects: use the node_modules copy and npx pi):
//   pi --no-extensions \
//     --extension ./node_modules/@earendil-works/pi-coding-agent/examples/extensions/todo.ts \
//     --extension ./examples/tool-result.ts
// Collapsed results show at most previewLineLimit data lines of whole rows plus a footer
// using Pi's tools-expand binding; expanded results show every row in full. Render at the
// width Pi supplies (already inside the tool shell). A real large-result producer should
// bound model-facing content during execution, not truncate data in its renderer.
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
type ViewInput = {
  d: Details | undefined;
  expanded: boolean;
  partial: boolean;
  failed: boolean;
  theme: Theme;
  fallback: string;
  keyHint: KeybindingHints["keyHint"];
};

/** Capped collapsed lines and complete wrapped expansion; no mutations or IO. */
class TodoResultView implements Component {
  private input!: ViewInput;
  private readonly table = new Table<Todo>({
    rows: [],
    columns,
    emptyText: "No todos",
    theme: this.tableTheme(),
  });

  private tableTheme(): TableTheme<Todo> {
    return {
      header: (text: string) => this.input.theme.style(text, { bold: true }),
      border: (text: string) => this.input.theme.fg("border", text),
      cell: (text, { columnId, row }) => {
        if (columnId === "done") return this.input.theme.fg(row.done ? "success" : "warning", text);
        return this.input.theme.fg(columnId === "text" && !row.done ? "text" : "toolOutput", text);
      },
    };
  }

  /** Change only what differs, so redraws and expand toggles keep prepared table geometry. */
  update(next: ViewInput): void {
    const previous = this.input as ViewInput | undefined;
    this.input = next;
    const rows = next.d?.todos ?? [];
    // Pi passes the same settled details object on redraw; a new result brings new rows.
    if (rows !== (previous?.d?.todos ?? [])) this.table.setRows(rows);
    if (next.expanded !== previous?.expanded) {
      // The budget includes the header; windows never split a wrapped todo.
      this.table.setWindow(
        next.expanded ? undefined : { offset: 0, maxHeight: 1 + previewLineLimit },
      );
    }
    if (next.theme !== previous?.theme) this.table.setTheme(this.tableTheme());
  }

  invalidate(): void {
    this.table.invalidate();
  }

  render(available: number): string[] {
    const { d, expanded, partial, failed, theme, fallback, keyHint } = this.input;
    const rows = d?.todos ?? [];
    const resultState = failed || d?.error ? "Failed" : partial ? "Updating" : "Done";
    const done = rows.filter(row => row.done).length;
    const counts = d
      ? `${rows.length} todos · ${done} done · ${rows.length - done} open`
      : "counts unavailable";
    const summary = resultState === "Done" && d ? counts : `${resultState} · ${counts}`;
    const width = Math.min(100, available);
    if (width <= 0) return [];
    const line = (text: string) => truncateToWidth(text, width);
    const more = (count: number, unit: "line" | "todo") => {
      const label = `${count} more ${unit}${count === 1 ? "" : "s"}`;
      const hint = keyHint("app.tools.expand", "to expand");
      const full = `... (${label}, ${hint})`;
      const footer = hint && visibleWidth(full) <= width ? full : `... (${label})`;
      return line(theme.fg("muted", footer));
    };
    const lines = [
      line(theme.fg(resultState === "Failed" ? "error" : partial ? "warning" : "success", summary)),
    ];
    if (failed || d?.error || !d) {
      const errorLines = new Text(
        d?.error ?? (fallback || "No structured result yet"),
        0,
        0,
      ).render(width);
      lines.push(...(expanded ? errorLines : errorLines.slice(0, previewLineLimit)));
      if (!expanded && errorLines.length > previewLineLimit)
        lines.push(more(errorLines.length - previewLineLimit, "line"));
    }
    if (d) {
      lines.push(...this.table.render(width));
      const { end, total } = this.table.getWindow(width);
      const hidden = this.table.measure(width).hiddenColumns;
      const notice = hidden.length
        ? `Hidden: ${hidden.map(column => column.header).join(" · ")} · widen to show`
        : undefined;
      if (notice) lines.push(line(theme.fg("muted", notice)));
      if (end < total) lines.push(more(total - end, "todo"));
    }
    return lines;
  }
}

/** Update the row's previous view in place when it is one of ours; otherwise create one. */
export function todoResultView(
  d: Details | undefined,
  expanded: boolean,
  partial: boolean,
  failed: boolean,
  theme: Theme,
  fallback: string,
  keyHint: KeybindingHints["keyHint"],
  previous?: Component,
): Component {
  const view = previous instanceof TodoResultView ? previous : new TodoResultView();
  view.update({ d, expanded, partial, failed, theme, fallback, keyHint });
  return view;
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
          (action, label) => (context.keyText(action) ? context.keyHint(action, label) : ""),
          context.lastComponent,
        );
      },
    };
    return renderers;
  });
}
