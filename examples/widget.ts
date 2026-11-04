import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import { Table, type CellSpan, type TableColumn } from "@pmbaumgartner/pi-table";
import {
  formatDuration,
  jobSpans,
  jobTheme,
  pipelineAt,
  pipelineElapsed,
  statusSpans,
  type Job,
  type JobsTheme,
} from "./jobs.js";

const barWidth = 32;
/** Keep the heading's counts near the table on very wide terminals. */
const maxWidth = 120;

/** A progress bar is just two spans; the theme colors them by job status. */
function progressSpans(job: Job): CellSpan[] {
  const filled = Math.round((job.progress ?? 0) * barWidth);
  return [
    { text: "━".repeat(filled), token: `bar-${job.status}` },
    { text: "━".repeat(barWidth - filled), token: "track" },
  ];
}

export const pipelineColumns: readonly TableColumn<Job>[] = [
  {
    id: "job",
    header: "Job",
    value: job => jobSpans(job),
    minWidth: 16,
    priority: 3,
  },
  { id: "status", header: "Status", value: job => statusSpans(job.status), width: 9, priority: 2 },
  { id: "progress", header: "Progress", value: progressSpans, width: barWidth, priority: 0 },
  {
    id: "duration",
    header: "Duration",
    value: job => formatDuration(job.seconds),
    width: 8,
    align: "right",
    priority: 1,
  },
];

/** Heading, live table and hidden-column notice; rows update on the underlying Table. */
export function pipelineView(theme: () => JobsTheme) {
  let tick = 0;
  const table = new Table<Job>({
    columns: pipelineColumns,
    rows: pipelineAt(tick),
    padding: 2,
    expand: true,
    theme: jobTheme(theme),
  });
  const heading = (width: number) => {
    const rows = pipelineAt(tick);
    const passed = rows.filter(job => job.status === "passed").length;
    const left =
      theme().style("Pipeline #4845", { fg: "accent", bold: true }) +
      theme().fg("muted", " · feat/live");
    const right = theme().fg(
      "muted",
      `${passed}/${rows.length} passed · ${formatDuration(pipelineElapsed(tick))}`,
    );
    const gap = width - visibleWidth(left) - visibleWidth(right);
    return truncateToWidth(gap >= 2 ? left + " ".repeat(gap) + right : `${left}  ${right}`, width);
  };
  const component: Component = {
    render: available => {
      const width = Math.min(available, maxWidth);
      if (width <= 0) return [];
      const lines = [heading(width), ...table.render(width)];
      const hidden = table.measure(width).hiddenColumns;
      if (hidden.length) {
        const names = hidden.map(column => column.label).join(" · ");
        lines.push(truncateToWidth(theme().fg("muted", `Hidden: ${names} · widen to show`), width));
      }
      return lines;
    },
    invalidate: () => table.invalidate(),
  };
  return {
    component,
    advance() {
      // setRows invalidates; styling callbacks read the active Pi host theme.
      table.setRows(pipelineAt(++tick));
    },
  };
}

/**
 * Build the library first: npm run build.
 * Run with: pi --extension ./examples/widget.ts
 */
export default function widgetExample(pi: ExtensionAPI): void {
  let stop: (() => void) | undefined;
  const cleanup = () => {
    stop?.();
    stop = undefined;
  };
  // Reload and session replacement shut down the old runtime.
  pi.on("session_shutdown", cleanup);
  pi.on("session_start", cleanup);

  pi.registerCommand("table-demo", {
    description: "Show a simulated live CI pipeline (clear to stop and remove)",
    // Pi command handlers must return a Promise, even for synchronous updates.
    // eslint-disable-next-line @typescript-eslint/require-await
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-demo needs the terminal UI", "warning");
        return;
      }
      cleanup();
      if (args.trim() === "clear") {
        ctx.ui.setWidget("table-demo", undefined);
        return;
      }

      ctx.ui.setWidget("table-demo", tui => {
        const view = pipelineView(() => ctx.ui.theme);
        const timer = setInterval(() => {
          view.advance();
          tui.requestRender();
        }, 1000);
        let disposed = false;
        const dispose = () => {
          if (disposed) return;
          disposed = true;
          clearInterval(timer);
        };
        stop = dispose;
        return { ...view.component, dispose };
      });
    },
  });
}
