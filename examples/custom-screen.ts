import { getSelectListTheme, rawKeyHint, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  Input,
  Key,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type KeybindingsManager,
  type TUI,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import { SelectTable, sortRows } from "@pmbaumgartner/pi-table";
import {
  jobColumns,
  jobTheme,
  matchesJob,
  sampleJobs,
  type Job,
  type JobSort,
  type JobsTheme,
} from "./jobs.js";

const views = ["All", "Running", "Failed"] as const;
type View = (typeof views)[number];
const inView = (job: Job, view: View) =>
  view === "All" ||
  (view === "Running"
    ? job.status === "running" || job.status === "queued"
    : job.status === "failed");

const selectActions = [
  "tui.select.up",
  "tui.select.down",
  "tui.select.pageUp",
  "tui.select.pageDown",
  "tui.select.confirm",
  "tui.select.cancel",
] as const;

/** Terminal rows below which the browser shows a resize/cancel view instead of a table. */
const minimumRows = 14;
/** Heading, controls and the blank line above the table; blank line and hints below it. */
const fixedLines = 5;

type Region = { x: number; y: number; width: number; height: number };

/**
 * A jobs browser in a framed overlay. SelectTable owns selection, filtering and paging;
 * the screen composes Pi's Input, view tabs, sorting and hints around it.
 * Type to search job, branch or run number. Tab/shift+tab switch views, ctrl+s toggles
 * newest/slowest (each only while not bound to a selection action), escape clears a search
 * before closing, and the configured cancel keys close. fill: true keeps the panel height
 * stable while filtering; very short terminals show a resize/cancel view instead.
 * Mouse events are translated into the table's last-rendered region; outside hits are ignored.
 */
export function createJobBrowser(
  tui: Pick<TUI, "requestRender"> & { terminal?: { rows: number } },
  theme: () => JobsTheme,
  // Pi's injected manager: the user's bindings drive both input and the displayed hints.
  keybindings: KeybindingsManager,
  done: (job: Job | undefined) => void,
  initialRows: readonly Job[] = sampleJobs(),
) {
  let closed = false;
  let rows = initialRows;
  let view: View = "All";
  let sort: JobSort = "newest";
  let tableRegion: Region | undefined;
  const input = new Input({
    prompt: "",
    placeholder: "job, branch or #",
    placeholderStyle: text => theme().fg("dim", text),
  });
  input.focused = true;
  const finish = (job: Job | undefined) => {
    if (closed) return;
    closed = true;
    tableRegion = undefined;
    done(job);
  };
  const query = () => input.getValue().trim();
  const terminalRows = () => tui.terminal?.rows ?? 24;
  const ordered = () =>
    sortRows(rows, jobColumns(), {
      columnId: sort === "newest" ? "id" : "duration",
      direction: "descending",
    });
  const table = new SelectTable<Job>({
    columns: jobColumns(),
    rows: ordered(),
    maxHeight: terminalRows() - fixedLines, // Refined for the frame and notice on render.
    fill: true,
    showPosition: false,
    padding: 2,
    expand: true,
    getRowId: job => String(job.id),
    keybindings,
    theme: jobTheme(theme),
    // Selected text color comes from jobTheme, so status colors survive selection.
    selectTheme: { ...getSelectListTheme(), selectedText: text => text },
    onSelect: job => finish(job),
    onCancel: () => finish(undefined),
  });
  const unbound = (data: string) =>
    !selectActions.some(action => keybindings.matches(data, action));
  const canSort = () => rows.length > 1 && unbound("\x13");
  const canSwitchView = () => unbound("\t");
  const refresh = () => {
    const search = query();
    table.setColumns(jobColumns({ query: search, sort }));
    table.setFilter(job => inView(job, view) && (!search || matchesJob(job, search)));
  };
  const updateRows = (next: readonly Job[]) => {
    if (closed) return;
    rows = next;
    table.setRows(ordered());
    tui.requestRender();
  };

  const heading = (width: number) => {
    const t = theme();
    const count = (status: Job["status"]) => rows.filter(job => job.status === status).length;
    const left = t.style("CI jobs", { fg: "accent", bold: true }) + t.fg("muted", " · pi-table");
    const failed = count("failed");
    const right =
      t.fg("muted", `${rows.length} jobs · ${count("running")} running · `) +
      t.fg(failed ? "error" : "muted", `${failed} failed`);
    const gap = width - visibleWidth(left) - visibleWidth(right);
    return truncateToWidth(gap >= 2 ? left + " ".repeat(gap) + right : `${left}  ${right}`, width);
  };
  const controls = (width: number) => {
    const t = theme();
    const tabs = views
      .map(name =>
        name === view ? t.style(name, { fg: "accent", bold: true }) : t.fg("dim", name),
      )
      .join("  ");
    const prefix = `${tabs}    ${t.fg("muted", "Search: ")}`;
    const { total } = table.getPosition();
    const count = query() || view !== "All" ? t.fg("muted", `  ${total}/${rows.length}`) : "";
    const available = Math.max(1, width - visibleWidth(prefix) - visibleWidth(count));
    const field = Math.min(available, Math.max(18, visibleWidth(input.getValue()) + 1));
    return truncateToWidth(prefix + (input.render(field)[0] ?? "") + count, width);
  };
  const hints = (width: number) => {
    const state = table.getNavigationState();
    const keyHint = (action: (typeof selectActions)[number], label: string) => {
      const keys = keybindings.getKeys(action);
      return keys.length ? rawKeyHint(keys.join("/"), label) : undefined;
    };
    const items: { text: string | undefined; priority: number }[] = [];
    if (table.focused) {
      if (state.canMoveUp || state.canMoveDown) {
        const keys = [
          ...keybindings.getKeys("tui.select.up"),
          ...keybindings.getKeys("tui.select.down"),
        ];
        const text = keys.join("/").replace("up/down", "↑↓");
        items.push({ text: keys.length ? rawKeyHint(text, "move") : undefined, priority: 2 });
      }
      if (state.canConfirm)
        items.push({ text: keyHint("tui.select.confirm", "open"), priority: 3 });
      if (canSwitchView()) items.push({ text: rawKeyHint("tab", "view"), priority: 1 });
      if (canSort()) items.push({ text: rawKeyHint("ctrl+s", "sort"), priority: 0 });
      if (query() && keybindings.matches("\x1b", "tui.select.cancel")) {
        items.push({ text: rawKeyHint("escape", "clear"), priority: 4 });
      } else items.push({ text: keyHint("tui.select.cancel", "close"), priority: 4 });
    }
    // Shed the least important hints first, but display the rest in Pi order.
    const retained = items.filter(item => item.text);
    const text = () => retained.map(item => item.text).join("  ");
    while (retained.length > 1 && visibleWidth(text()) > width) {
      const lowest = Math.min(...retained.map(item => item.priority));
      retained.splice(
        retained.findIndex(item => item.priority === lowest),
        1,
      );
    }
    // Position is optional: never displace a useful control to show it.
    const { position, total } = table.getPosition();
    const where = theme().fg("dim", `(${position}/${total})`);
    const withPosition = `${text()}  ${where}`;
    const line = state.hasMoreRows && visibleWidth(withPosition) <= width ? withPosition : text();
    return truncateToWidth(line, width);
  };

  return {
    capturesViewportInput: table.capturesViewportInput,
    get focused() {
      return table.focused;
    },
    set focused(value: boolean) {
      if (!closed) {
        table.focused = value;
        input.focused = value;
      }
    },
    updateRows,
    render(width: number): string[] {
      tableRegion = undefined;
      if (closed || width <= 0) return [];
      const height = terminalRows() - 2; // The overlay keeps a one-row margin top and bottom.
      if (terminalRows() < minimumRows) {
        const keys = keybindings.getKeys("tui.select.cancel").join("/");
        const title = theme().style("CI jobs", { fg: "accent", bold: true });
        return [
          truncateToWidth(`${title} · enlarge terminal`, width),
          ...(keys ? [truncateToWidth(rawKeyHint(keys, "close"), width)] : []),
        ].slice(0, Math.max(0, height));
      }
      const framed = width >= 12;
      const inner = framed ? width - 6 : width;
      const padY = framed && terminalRows() >= 18 ? 1 : 0;
      const hidden = table.measure(inner).hiddenColumns;
      const names = hidden.map(column => column.label).join(" · ");
      const notice = hidden.length
        ? [truncateToWidth(theme().fg("muted", `Hidden: ${names} · widen to show`), inner)]
        : [];
      const frameLines = framed ? 2 + 2 * padY : 0;
      table.setMaxHeight(Math.max(0, height - frameLines - fixedLines - notice.length));
      const tableLines = table.render(inner);
      const top = [heading(inner), controls(inner), ""];
      const content = [...top, ...tableLines, ...notice, "", hints(inner)];
      if (tableLines.length) {
        const y = (framed ? 1 + padY : 0) + top.length;
        tableRegion = { x: framed ? 3 : 0, y, width: inner, height: tableLines.length };
      }
      if (!framed) return content;
      const border = (text: string) => theme().fg("border", text);
      const pad = (text: string) =>
        border("│") + "  " + truncateToWidth(text, inner, "...", true) + "  " + border("│");
      const space = Array.from({ length: padY }, () => pad(""));
      return [
        border(`╭${"─".repeat(width - 2)}╮`),
        ...space,
        ...content.map(pad),
        ...space,
        border(`╰${"─".repeat(width - 2)}╯`),
      ];
    },
    invalidate() {
      if (!closed) {
        input.invalidate();
        table.invalidate();
      }
    },
    handleMouse(event: TuiMouseEvent) {
      const region = tableRegion;
      if (closed || terminalRows() < minimumRows || !region) return;
      if (
        event.x < region.x ||
        event.x >= region.x + region.width ||
        event.y < region.y ||
        event.y >= region.y + region.height
      )
        return;
      return table.handleMouse({
        ...event,
        x: event.x - region.x,
        y: event.y - region.y,
        width: region.width,
        height: region.height,
      });
    },
    handleInput(data: string) {
      if (closed || !table.focused) return;
      if (terminalRows() < minimumRows) {
        if (keybindings.matches(data, "tui.select.cancel")) finish(undefined);
        return;
      }
      if (!unbound(data)) {
        // Escape backs out one level: clear the search, then close.
        const clears = keybindings.matches(data, "tui.select.cancel") && matchesKey(data, "escape");
        if (clears && query()) {
          input.setValue("");
          refresh();
        } else table.handleInput(data);
      } else if (
        canSwitchView() &&
        (matchesKey(data, Key.tab) || matchesKey(data, Key.shift("tab")))
      ) {
        const step = matchesKey(data, Key.tab) ? 1 : -1;
        view = views[(views.indexOf(view) + step + views.length) % views.length] ?? "All";
        refresh();
      } else if (canSort() && matchesKey(data, "ctrl+s")) {
        sort = sort === "newest" ? "slowest" : "newest";
        refresh();
        updateRows(rows); // setRows keeps the selected run through reordering.
      } else {
        input.handleInput(data);
        refresh();
      }
      tui.requestRender();
    },
    dispose() {
      closed = true;
      tableRegion = undefined;
    },
  };
}

export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Browse CI jobs with search, views, sorting and mouse selection",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-screen needs the terminal UI", "warning");
        return;
      }
      let host: TUI | undefined;
      const chosen = await ctx.ui.custom<Job | undefined>(
        (tui, _theme, keybindings, done) => {
          host = tui;
          return createJobBrowser(tui, () => ctx.ui.theme, keybindings, done);
        },
        {
          overlay: true,
          // Cap reading width on very wide terminals; recomputed on resize.
          overlayOptions: () => ({
            anchor: "center",
            width: Math.min(120, Math.floor((host?.terminal.columns ?? 100) * 0.9)),
            maxHeight: "100%",
            margin: 1,
          }),
        },
      );
      if (chosen) ctx.ui.notify(`Selected #${chosen.id} ${chosen.stage} · ${chosen.name}`, "info");
    },
  });
}
