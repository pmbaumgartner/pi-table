import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  matchSpans,
  type CellSpan,
  type TableColumn,
  type TableTheme,
} from "@pmbaumgartner/pi-table";

export type JobStatus = "queued" | "running" | "passed" | "failed";

export interface Job {
  id: number;
  stage: string;
  name: string;
  branch: string;
  status: JobStatus;
  seconds: number;
  /** Minutes since the job started, for the relative "Started" column. */
  startedAgo: number;
  /** Durations of the previous eight runs, oldest first, in seconds. */
  history?: readonly number[];
  /** 0–1 completion, shown by the pipeline widget. */
  progress?: number;
}

/** The subset of Pi's Theme the examples style with; tests can supply a plain one. */
export type JobsTheme = Pick<Theme, "fg" | "style">;

export type JobSort = "newest" | "slowest";

const statusLabels: Record<JobStatus, string> = {
  queued: "· queued",
  running: "• running",
  passed: "✓ passed",
  failed: "× failed",
};

export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s` : `${seconds}s`;
}

export function formatAgo(minutes: number): string {
  if (minutes < 1) return "now";
  return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
}

/** Highlight matches in source text; unmatched text keeps its semantic base token. */
function searchable(text: string, query: string, base?: string): CellSpan[] {
  return matchSpans(text, query).map(span =>
    span.token || base === undefined ? span : { text: span.text, token: base },
  );
}

/** Stage prefix and name as spans, so search can highlight either part. */
export function jobSpans(job: Job, query = ""): CellSpan[] {
  return [
    ...searchable(job.stage.padEnd(6), query, "stage"),
    { text: " · ", token: "stage" },
    ...searchable(job.name, query),
  ];
}

export function statusSpans(status: JobStatus): CellSpan[] {
  return [{ text: statusLabels[status], token: status }];
}

export function matchesJob(job: Job, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return `${job.id} ${job.stage} ${job.name} ${job.branch}`.toLowerCase().includes(needle);
}

/**
 * Scale each job's history to its own range. Leave the top two eighths blank
 * so the bars don't touch the sparkline in the row above.
 */
function trend(seconds: readonly number[]): string {
  if (!seconds.length) return "";
  const min = Math.min(...seconds);
  const range = Math.max(1, Math.max(...seconds) - min);
  return seconds.map(value => "▁▂▃▄▅▆"[Math.round((5 * (value - min)) / range)]).join("");
}

/**
 * Narrow screens hide Trend first, then Started, Branch and Duration.
 * Compact rows omit the stage to keep run IDs and names readable.
 */
export function jobColumns({
  query = "",
  sort = "newest",
  compact = false,
}: { query?: string; sort?: JobSort; compact?: boolean } = {}): TableColumn<Job>[] {
  const arrow = (column: JobSort) => (sort === column ? " ↓" : "");
  return [
    {
      id: "id",
      header: `#${arrow("newest")}`,
      label: "Run",
      value: job => searchable(String(job.id), query),
      compare: (a, b) => a.id - b.id,
      shrink: false,
      grow: 0,
      priority: compact ? 4 : 3,
    },
    {
      id: "job",
      header: "Job",
      value: job => (compact ? searchable(job.name, query) : jobSpans(job, query)),
      minWidth: compact ? 14 : 16,
      maxWidth: 44,
      overflow: "ellipsis",
      priority: 5,
    },
    {
      id: "branch",
      header: "Branch",
      value: job => searchable(job.branch, query, "muted"),
      minWidth: 12,
      maxWidth: 24,
      grow: 0,
      overflow: "ellipsis",
      priority: 2,
    },
    {
      id: "status",
      header: "Status",
      value: job => statusSpans(job.status),
      width: 9,
      priority: 4,
    },
    {
      id: "trend",
      header: "Trend",
      value: job => trend(job.history ?? []),
      width: 8,
    },
    {
      id: "duration",
      header: `Time${arrow("slowest")}`,
      label: "Duration",
      value: job => formatDuration(job.seconds),
      compare: (a, b) => a.seconds - b.seconds,
      width: 7,
      align: "right",
      priority: 3,
    },
    {
      id: "started",
      header: "Started",
      value: job => formatAgo(job.startedAgo),
      width: 7,
      align: "right",
      priority: 1,
    },
  ];
}

const statusColors = {
  queued: "dim",
  running: "warning",
  passed: "success",
  failed: "error",
} as const;

/** Styling resolved from the live host theme at render time; data stays uncolored. */
export function jobTheme(theme: () => JobsTheme): TableTheme<Job> {
  return {
    header: text => theme().style(text, { fg: "muted", bold: true }),
    border: text => theme().fg("border", text),
    emptyText: text => theme().fg("muted", text),
    cell: (text, { columnId, selected, focused }) => {
      if (columnId === "trend") return theme().fg("syntaxFunction", text);
      if (selected && focused) return theme().fg("text", text);
      return columnId === "started" ? theme().fg("muted", text) : text;
    },
    span: (text, token, { selected, focused }) => {
      const active = theme();
      if (token === "match") {
        // Keep the selection background uninterrupted through a highlighted match.
        return selected && focused
          ? active.style(text, { fg: "warning", bold: true, underline: true })
          : active.style(text, { fg: "searchMatchText", bg: "searchMatchBg", underline: true });
      }
      if (token && token in statusColors) return active.fg(statusColors[token as JobStatus], text);
      if (token?.startsWith("bar-"))
        return active.fg(statusColors[token.slice(4) as JobStatus], text);
      if (token === "track") return active.fg("scrollbarTrack", text);
      if (selected && focused) return active.style(text, { fg: "text", bold: true });
      if (token === "stage" || token === "muted") return active.fg("muted", text);
      return text; // Unstyled text, generated padding and unknown tokens.
    },
  };
}

/** A realistic mix of runs for the jobs browser. */
export function sampleJobs(): Job[] {
  // prettier-ignore
  const runs: [string, string, string, JobStatus, number, number, number[]][] = [
    ["test", "Postgres 17", "feat/search", "running", 48, 1, [145, 101, 127, 206, 164, 189, 251, 141]],
    ["build", "docs site", "feat/search", "running", 31, 1, [23, 19, 32, 24, 26, 17, 14, 16]],
    ["deploy", "preview environment", "feat/search", "queued", 0, 0, [53, 49, 71, 44, 39, 36, 40, 27]],
    ["test", "unit (Node 24)", "fix/ellipsis", "failed", 92, 4, [89, 87, 96, 91, 140, 118, 169, 194]],
    ["lint", "ESLint + Prettier", "fix/ellipsis", "passed", 23, 5, [17, 24, 35, 31, 19, 27, 14, 22]],
    ["build", "CLI bundle", "fix/ellipsis", "passed", 64, 6, [62, 54, 53, 72, 64, 102, 67, 61]],
    ["test", "unit (Node 25)", "main", "passed", 88, 12, [84, 112, 76, 89, 93, 70, 78, 86]],
    ["test", "browser matrix", "main", "passed", 251, 13, [109, 80, 87, 95, 163, 227, 231, 236]],
    ["build", "Linux arm64", "main", "passed", 61, 14, [91, 86, 68, 79, 68, 51, 66, 64]],
    ["release", "publish to npm", "main", "running", 17, 0, [23, 43, 24, 28, 32, 28, 17, 21]],
    ["test", "Unicode snapshots", "feat/emoji", "failed", 137, 22, [54, 85, 108, 93, 134, 115, 186, 165]],
    ["lint", "typecheck", "feat/emoji", "passed", 41, 23, [41, 35, 46, 57, 29, 26, 33, 41]],
    ["build", "compile (Node 24)", "feat/emoji", "passed", 66, 24, [62, 68, 75, 61, 55, 43, 56, 73]],
    ["test", "unit (Windows)", "chore/pi-tui", "passed", 95, 38, [110, 114, 93, 89, 56, 61, 70, 89]],
    ["lint", "ESLint + Prettier", "chore/pi-tui", "passed", 21, 39, [20, 24, 21, 35, 30, 19, 17, 23]],
    ["build", "compile (Node 24)", "chore/pi-tui", "passed", 59, 40, [58, 54, 53, 46, 87, 76, 62, 57]],
    ["bench", "render 10k rows", "perf/layout", "passed", 312, 55, [432, 381, 388, 316, 323, 291, 314, 310]],
    ["test", "unit (macOS)", "perf/layout", "passed", 90, 58, [98, 127, 83, 86, 72, 53, 99, 92]],
    ["build", "compile (Node 24)", "perf/layout", "passed", 63, 59, [56, 70, 64, 51, 62, 78, 66, 61]],
    ["deploy", "docs to pages", "main", "passed", 44, 70, [49, 58, 33, 47, 54, 33, 38, 42]],
    ["test", "SQLite WAL", "main", "passed", 133, 72, [102, 141, 132, 83, 77, 97, 80, 91]],
    ["lint", "ESLint + Prettier", "main", "passed", 24, 73, [18, 26, 19, 40, 32, 23, 22, 25]],
    ["test", "fullscreen E2E", "feat/mouse", "failed", 208, 95, [74, 64, 99, 121, 99, 83, 155, 210]],
    ["build", "compile (Node 24)", "feat/mouse", "passed", 62, 97, [75, 47, 64, 80, 67, 49, 57, 59]],
  ];
  return runs.map(([stage, name, branch, status, seconds, startedAgo, history], index) => ({
    id: 4844 - index,
    stage,
    name,
    branch,
    status,
    seconds,
    startedAgo,
    history,
  }));
}

const pipeline: { stage: string; name: string; start: number; ticks: number }[] = [
  { stage: "build", name: "compile (Node 24)", start: 0, ticks: 5 },
  { stage: "lint", name: "ESLint + Prettier", start: 0, ticks: 3 },
  { stage: "test", name: "unit (Node 25)", start: 5, ticks: 6 },
  { stage: "test", name: "Postgres 17", start: 5, ticks: 9 },
  { stage: "build", name: "docs site", start: 5, ticks: 4 },
  { stage: "deploy", name: "preview environment", start: 14, ticks: 4 },
];

/** Ticks per simulated pipeline run, including a pause before it restarts. */
export const pipelineLength = 22;
const pipelineEnd = Math.max(...pipeline.map(job => job.start + job.ticks));

/** Simulated wall-clock seconds for the pipeline at this tick. */
export function pipelineElapsed(tick: number): number {
  return Math.min(tick % pipelineLength, pipelineEnd) * 13;
}

/** Simulated pipeline: immutable rows per tick, restarting after a short pause. */
export function pipelineAt(tick: number): Job[] {
  const t = tick % pipelineLength;
  return pipeline.map((job, index) => {
    const elapsed = Math.max(0, Math.min(job.ticks, t - job.start));
    const status: JobStatus = t < job.start ? "queued" : elapsed < job.ticks ? "running" : "passed";
    return {
      id: 4845 + index,
      stage: job.stage,
      name: job.name,
      branch: "feat/search",
      status,
      seconds: elapsed * 13,
      startedAgo: 0,
      progress: elapsed / job.ticks,
    };
  });
}
