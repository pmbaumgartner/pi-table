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
    ...searchable(job.stage, query, "stage"),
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
 * Columns for the jobs browser. Lower priorities hide first on narrow screens: Started,
 * then Branch and Duration. Compact rows omit the stage to keep run IDs and names readable.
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
      if (selected && focused) return theme().fg("accent", text);
      return columnId === "started" ? theme().fg("muted", text) : text;
    },
    span: (text, token, { selected, focused }) => {
      const active = theme();
      if (token === "match")
        return active.style(text, { fg: "searchMatchText", bg: "searchMatchBg", underline: true });
      if (token && token in statusColors) return active.fg(statusColors[token as JobStatus], text);
      if (token?.startsWith("bar-"))
        return active.fg(statusColors[token.slice(4) as JobStatus], text);
      if (token === "track") return active.fg("dim", text);
      if (selected && focused) return active.fg("accent", text);
      if (token === "stage" || token === "muted") return active.fg("muted", text);
      return text; // Unstyled text, generated padding and unknown tokens.
    },
  };
}

/** A realistic mix of runs for the jobs browser. */
export function sampleJobs(): Job[] {
  const runs: [string, string, string, JobStatus, number, number][] = [
    ["test", "integration (pg 17)", "feat/live", "running", 48, 1],
    ["build", "docs site", "feat/live", "running", 31, 1],
    ["deploy", "preview environment", "feat/live", "queued", 0, 0],
    ["test", "unit (node 24)", "fix/ellipsis", "failed", 92, 4],
    ["lint", "eslint + prettier", "fix/ellipsis", "passed", 23, 5],
    ["build", "compile (node 24)", "fix/ellipsis", "passed", 64, 6],
    ["test", "unit (node 24)", "main", "passed", 88, 12],
    ["test", "integration (pg 17)", "main", "passed", 251, 13],
    ["build", "compile (node 24)", "main", "passed", 61, 14],
    ["release", "publish to npm", "main", "running", 17, 0],
    ["test", "snapshot (unicode)", "feat/badges", "failed", 137, 22],
    ["lint", "typecheck", "feat/badges", "passed", 41, 23],
    ["build", "compile (node 24)", "feat/badges", "passed", 66, 24],
    ["test", "unit (node 22)", "chore/pi-tui", "passed", 95, 38],
    ["lint", "eslint + prettier", "chore/pi-tui", "passed", 21, 39],
    ["build", "compile (node 22)", "chore/pi-tui", "passed", 59, 40],
    ["bench", "render 10k rows", "perf/layout", "passed", 312, 55],
    ["test", "unit (node 24)", "perf/layout", "passed", 90, 58],
    ["build", "compile (node 24)", "perf/layout", "passed", 63, 59],
    ["deploy", "docs to pages", "main", "passed", 44, 70],
    ["test", "integration (sqlite)", "main", "passed", 133, 72],
    ["lint", "eslint + prettier", "main", "passed", 24, 73],
    ["test", "e2e (fullscreen)", "feat/mouse", "failed", 208, 95],
    ["build", "compile (node 24)", "feat/mouse", "passed", 62, 97],
  ];
  return runs.map(([stage, name, branch, status, seconds, startedAgo], index) => ({
    id: 4844 - index,
    stage,
    name,
    branch,
    status,
    seconds,
    startedAgo,
  }));
}

const pipeline: { stage: string; name: string; start: number; ticks: number }[] = [
  { stage: "build", name: "compile (node 24)", start: 0, ticks: 5 },
  { stage: "lint", name: "eslint + prettier", start: 0, ticks: 3 },
  { stage: "test", name: "unit (node 24)", start: 5, ticks: 6 },
  { stage: "test", name: "integration (pg 17)", start: 5, ticks: 9 },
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
      branch: "feat/live",
      status,
      seconds: elapsed * 13 + (elapsed ? index * 3 : 0),
      startedAgo: 0,
      progress: elapsed / job.ticks,
    };
  });
}
