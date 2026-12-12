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

const views = ["All", "Active", "Failed"] as const;
type View = (typeof views)[number];
const inView = (job: Job, view: View) =>
  view === "All" ||
  (view === "Active"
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
type SelectAction = (typeof selectActions)[number];
const printable = (key: string) => /^(?:shift\+)?(?:space|.)$/iu.test(key);

/** Leave room for a run number, a job name and a way to close the browser. */
const minimumWidth = 25;
const minimumRows = 14;
/** Three lines above the table, plus a blank line and hints below it. */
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
  let compact = false;
  let tooNarrow = false;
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
    maxHeight: Math.max(0, terminalRows() - fixedLines),
    fill: true,
    showPosition: false,
    padding: 2,
    expand: true,
    getRowId: job => String(job.id),
    keybindings,
    theme: jobTheme(theme),
    // Highlight the whole row, including the gaps, without overriding status colors.
    selectTheme: {
      ...getSelectListTheme(),
      selectedPrefix: text => theme().style(text, { fg: "accent", bg: "selectedBg", bold: true }),
      selectedText: text => theme().style(text, { bg: "selectedBg" }),
    },
    onSelect: job => finish(job),
    onCancel: () => finish(undefined),
  });
  // Keep printable navigation and confirmation keys available to search. Pi's Input
  // itself reserves cancel bindings, which must still let the user leave the browser.
  const selectionKeys = (action: SelectAction) => {
    const keys = keybindings.getKeys(action);
    return action === "tui.select.cancel" ? keys : keys.filter(key => !printable(key));
  };
  const unbound = (data: string) =>
    !selectActions.some(action => selectionKeys(action).some(key => matchesKey(data, key)));
  const canSort = () => rows.length > 1 && unbound("\x13");
  const canSwitchView = () => unbound("\t");
  const refresh = () => {
    const search = query();
    table.setColumns(jobColumns({ query: search, sort, compact }));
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
    const left =
      t.style("CI jobs", { fg: "accent", bold: true }) +
      (compact ? "" : t.fg("muted", " · pi-table"));
    const failed = count("failed");
    const total = compact ? "" : `${rows.length} jobs · `;
    const right =
      t.fg("muted", total) +
      t.fg("warning", `${count("running")} running`) +
      t.fg("muted", " · ") +
      t.fg(failed ? "error" : "muted", `${failed} failed`);
    const gap = width - visibleWidth(left) - visibleWidth(right);
    return truncateToWidth(gap >= 2 ? left + " ".repeat(gap) + right : `${left}  ${right}`, width);
  };
  const controls = (width: number) => {
    const t = theme();
    const tabs = views
      .map(name =>
        name === view ? t.style(`[${name}]`, { fg: "accent", bold: true }) : t.fg("muted", name),
      )
      .join("  ");
    const search = t.fg("muted", "Search: ");
    const { total } = table.getPosition();
    const count =
      compact || query() || view !== "All" ? t.fg("muted", `  ${total}/${rows.length}`) : "";
    if (compact) {
      const field = input.render(width - visibleWidth(search))[0] ?? "";
      return [visibleWidth(tabs + count) <= width ? tabs + count : tabs, search + field];
    }
    const prefix = `${tabs}    ${search}`;
    const available = Math.max(1, width - visibleWidth(prefix) - visibleWidth(count));
    const field = Math.min(available, Math.max(18, visibleWidth(input.getValue()) + 1));
    return [prefix + (input.render(field)[0] ?? "") + count, ""];
  };
  const hints = (width: number) => {
    const state = table.getNavigationState();
    const keyHint = (action: SelectAction, label: string) => {
      const keys = selectionKeys(action);
      const key = compact ? keys[0]?.replace(/^escape$/, "esc") : keys.join("/");
      return key ? rawKeyHint(key, label) : undefined;
    };
    const items: { text: string | undefined; priority: number }[] = [];
    if (table.focused) {
      if (state.canMoveUp || state.canMoveDown) {
        const keys = [...selectionKeys("tui.select.up"), ...selectionKeys("tui.select.down")];
        const text = keys.join("/").replace("up/down", "↑↓");
        items.push({ text: keys.length ? rawKeyHint(text, "move") : undefined, priority: 2 });
      }
      if (state.canConfirm)
        items.push({ text: keyHint("tui.select.confirm", "select"), priority: 3 });
      if (canSwitchView()) items.push({ text: rawKeyHint("tab", "view"), priority: 1 });
      if (canSort()) items.push({ text: rawKeyHint("ctrl+s", "sort"), priority: 0 });
      if (query() && keybindings.matches("\x1b", "tui.select.cancel")) {
        items.push({ text: rawKeyHint(compact ? "esc" : "escape", "clear"), priority: 4 });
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
    render(available: number): string[] {
      tableRegion = undefined;
      tooNarrow = available < minimumWidth;
      if (closed || available <= 0) return [];
      const height = Math.max(1, terminalRows() - 2); // One-row margin top and bottom.
      if (tooNarrow || terminalRows() < minimumRows) {
        const keys = keybindings.getKeys("tui.select.cancel").join("/");
        const title = theme().style("CI jobs", { fg: "accent", bold: true });
        const lines = keys ? [truncateToWidth(rawKeyHint(keys, "close"), available)] : [];
        if (lines.length < height)
          lines.unshift(truncateToWidth(`${title} · enlarge terminal`, available));
        return lines;
      }
      // Let Pi resize the overlay and center a readable frame within very wide terminals.
      const width = Math.min(120, available);
      const offset = Math.floor((available - width) / 2);
      const useCompact = width < 56; // Full heading needs 50 cells inside the padded frame.
      if (compact !== useCompact) {
        compact = useCompact;
        table.updatePresentation({ padding: compact ? 1 : 2 });
        table.setColumns(jobColumns({ query: query(), sort, compact }));
      }
      const padX = compact ? 1 : 2;
      const inner = width - 2 * (1 + padX);
      const padY = terminalRows() >= 18 ? 1 : 0;
      const hidden = table.measure(inner).hiddenColumns;
      const names = hidden.map(column => (compact ? column.header : column.label)).join(" · ");
      const suffix = compact ? "" : " · widen to show";
      const detail = `Hidden: ${names}${suffix}`;
      const notice = hidden.length
        ? [
            theme().fg(
              "muted",
              visibleWidth(detail) <= inner ? detail : `${hidden.length} columns hidden`,
            ),
          ]
        : [];
      const frameLines = 2 + 2 * padY;
      table.setMaxHeight(Math.max(0, height - frameLines - fixedLines - notice.length));
      const tableLines = table.render(inner);
      const top = [heading(inner), ...controls(inner)];
      const content = [...top, ...tableLines, ...notice, "", hints(inner)];
      if (tableLines.length) {
        const y = 1 + padY + top.length;
        tableRegion = { x: offset + 1 + padX, y, width: inner, height: tableLines.length };
      }
      const border = (text: string) => theme().fg("border", text);
      const side = " ".repeat(padX);
      const pad = (text: string) =>
        border("│") + side + truncateToWidth(text, inner, "...", true) + side + border("│");
      const space = Array.from({ length: padY }, () => pad(""));
      return [
        border(`╭${"─".repeat(width - 2)}╮`),
        ...space,
        ...content.map(pad),
        ...space,
        border(`╰${"─".repeat(width - 2)}╯`),
      ].map(line => " ".repeat(offset) + line);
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
      if (tooNarrow || terminalRows() < minimumRows) {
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
      const chosen = await ctx.ui.custom<Job | undefined>(
        (tui, _theme, keybindings, done) =>
          createJobBrowser(tui, () => ctx.ui.theme, keybindings, done),
        {
          overlay: true,
          overlayOptions: { anchor: "center", width: "90%", maxHeight: "100%", margin: 1 },
        },
      );
      if (chosen) ctx.ui.notify(`Selected #${chosen.id} ${chosen.stage} · ${chosen.name}`, "info");
    },
  });
}
