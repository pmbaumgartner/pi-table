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

/** Two line weights keep progress legible even when the theme has no colors. */
function progressSpans(job: Job, barWidth: number): CellSpan[] {
  const filled = Math.round((job.progress ?? 0) * barWidth);
  return [
    { text: "━".repeat(filled), token: `bar-${job.status}` },
    { text: "─".repeat(barWidth - filled), token: "track" },
  ];
}

function pipelineColumns(compact: boolean): TableColumn<Job>[] {
  const barWidth = compact ? 10 : 24;
  return [
    {
      id: "job",
      header: "Job",
      value: job => (compact ? job.name : jobSpans(job)),
      minWidth: 14,
      overflow: "ellipsis",
      priority: 3,
    },
    {
      id: "status",
      header: "Status",
      value: job => statusSpans(job.status),
      width: 9,
      priority: 2,
    },
    {
      id: "progress",
      header: "Progress",
      value: job => progressSpans(job, barWidth),
      width: barWidth,
      priority: 1,
    },
    {
      id: "duration",
      header: "Duration",
      value: job => formatDuration(job.seconds),
      width: 8,
      align: "right",
      priority: 0,
    },
  ];
}

function outstanding(rows: Job[]) {
  const rank = { failed: 0, running: 1, queued: 2, passed: 3 };
  return rows
    .filter(job => job.status !== "passed")
    .sort((a, b) => rank[a.status] - rank[b.status]);
}

/** Keep both layouts current so a resize can switch views between ticks. */
export function pipelineView(theme: () => JobsTheme, terminal?: { rows: number }) {
  let tick = 0;
  let rows = pipelineAt(tick);
  const table = new Table<Job>({
    columns: pipelineColumns(false),
    rows,
    padding: 2,
    expand: true,
    theme: jobTheme(theme),
  });
  const compact = new Table<Job>({
    columns: pipelineColumns(true),
    rows: outstanding(rows),
    showHeader: false,
    emptyText: "",
    expand: true,
    theme: jobTheme(theme),
  });
  const heading = (width: number, more: number) => {
    const passed = rows.filter(job => job.status === "passed").length;
    const extra = width < 26 ? ` +${more}` : ` · ${more} more`;
    const counts = `${passed}/${rows.length} passed${more ? extra : ""}`;
    const name = width >= 36 ? "Pipeline #4845" : "#4845";
    const left =
      theme().style(name, { fg: "accent", bold: true }) +
      (width >= 60 ? theme().fg("muted", " · feat/live") : "");
    const gap = width - visibleWidth(left) - visibleWidth(counts);
    if (gap < 2) return truncateToWidth(theme().fg("muted", counts), width);
    const elapsed = ` · ${formatDuration(pipelineElapsed(tick))}`;
    const right = gap >= visibleWidth(elapsed) + 2 ? counts + elapsed : counts;
    return (
      left +
      " ".repeat(width - visibleWidth(left) - visibleWidth(right)) +
      theme().fg("muted", right)
    );
  };
  const component: Component = {
    render: available => {
      if (available <= 0) return [];
      const height = terminal?.rows ?? 24;
      if (available >= 75 && height >= 20) {
        const width = Math.min(available, 120);
        return [heading(width, 0), ...table.render(width)];
      }
      // Reserve eight rows for the transcript, editor and footer, plus our heading.
      const width = Math.min(available, 60);
      const maxHeight = width < 24 ? 0 : Math.max(0, Math.min(3, height - 9));
      compact.setWindow({ offset: 0, maxHeight });
      const { end, total } = compact.getWindow(width);
      return [heading(width, total - end), ...compact.render(width)];
    },
    invalidate: () => {
      table.invalidate();
      compact.invalidate();
    },
  };
  return {
    component,
    advance() {
      // setRows invalidates; styling callbacks read the active Pi host theme.
      rows = pipelineAt(++tick);
      table.setRows(rows);
      compact.setRows(outstanding(rows));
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
        const view = pipelineView(() => ctx.ui.theme, tui.terminal);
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
