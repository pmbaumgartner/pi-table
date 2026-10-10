import { DynamicBorder, rawKeyHint, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sortRows, type RowSortOptions } from "@local/pi-table";
import { createTaskTable, taskColumns, taskColumnDefinitions, taskReadingWidth, taskViewportWidth } from "./task-table.js";
import type { Task } from "./task-table.js";
import type { TablePage } from "./height-paging.js";
import { fitTablePages } from "./height-paging.js";

// Match Pi's overlay clamping, including its one-cell minimum on tiny terminals.
const screenMargin = { top: 1, bottom: 1, left: 2, right: 2 };
const screenWidth = (columns: number) => taskViewportWidth(Math.max(1, columns - screenMargin.left - screenMargin.right));
const screenHeight = (rows: number) => Math.max(1, rows - screenMargin.top - screenMargin.bottom);
// Caption, two native boundaries, and one control line (no nested table frame).
const screenChromeHeight = 4;

/** Build first, then load with pi --extension ./examples/custom-screen.ts. */
export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Inspect 24 tasks with height-budgeted paging and sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        if (ctx.hasUI) ctx.ui.notify("/table-screen needs the terminal UI", "warning");
        return;
      }

      let prepareViewport: (width: number, height: number) => void = () => {};
      await ctx.ui.custom<void>((tui, _theme, keybindings, done) => {
        const rows: Task[] = Array.from({ length: 24 }, (_, index) => ({
          name: `Task ${String(index + 1).padStart(2, "0")}${index === 6 ? "\nMultiline task detail" : ""}`,
          status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
          seconds: (index * 7) % 31,
        }));
        let page = 0;
        let pageCount = 1;
        // Consumer-owned cycle: no selection state belongs in Table.
        const sorts: readonly (RowSortOptions | undefined)[] = [
          undefined,
          { columnId: "name", direction: "ascending" },
          { columnId: "name", direction: "descending" },
          { columnId: "time", direction: "ascending" },
          { columnId: "time", direction: "descending" },
        ];
        const labels = ["task order", "task ascending", "task descending", "time ascending", "time descending"];
        let sortIndex = 0;
        let closed = false;
        const table = createTaskTable(() => ctx.ui.theme);
        const hint = (action: "tui.select.pageUp" | "tui.select.pageDown" | "tui.select.cancel", label: string) =>
          rawKeyHint(keybindings.getKeys(action).join("/"), label);
        const closeHint = () => hint("tui.select.cancel", "close");
        const controls = () => {
          // Never truncate away cancellation to make room for secondary actions.
          let line = truncateToWidth(closeHint(), width);
          for (const item of [
            rawKeyHint("s", `sort: ${labels[(sortIndex + 1) % sorts.length]}`),
            hint("tui.select.pageUp", "previous"), hint("tui.select.pageDown", "next"),
          ]) {
            if (visibleWidth(`${line}  ${item}`) <= width) line += `  ${item}`;
          }
          return line;
        };
        const boundary = new DynamicBorder(text => ctx.ui.theme.fg("border", text));
        let width = screenWidth(tui.terminal.columns);
        let height = screenHeight(tui.terminal.rows);
        let lines: string[] = [];
        let ordered = rows;
        let pages: TablePage[] = [];

        const prepareLines = () => {
          if (width === 0) { lines = []; return; }
          const close = truncateToWidth(closeHint(), width);
          if (!Number.isSafeInteger(height) || height < 1) {
            lines = [truncateToWidth(`${closeHint()}  host height unavailable`, width)];
            return;
          }
          const hints = [truncateToWidth(controls(), width)];
          const tableBudget = height - screenChromeHeight;
          if (tableBudget < 1) {
            lines = [close];
            if (height >= 2) lines.push(truncateToWidth("Resize to view tasks", width));
            return;
          }
          const selected = pages[page]!;
          table.setRows(ordered.slice(selected.start, selected.end));
          const caption = truncateToWidth(ctx.ui.theme.style(`${labels[sortIndex]} · page ${page + 1}/${pageCount} · Task inspection`, { fg: "accent", bold: true }), width);
          const body = selected.fits ? table.render(width)
            : [truncateToWidth(`Row cannot fit; resize or ${hint("tui.select.pageUp", "previous")}  ${hint("tui.select.pageDown", "next")}`, width)];
          lines = [...boundary.render(width), caption, ...body, ...hints, ...boundary.render(width)];
        };
        const preparePages = () => {
          const sort = sorts[sortIndex];
          ordered = sort ? sortRows(rows, taskColumnDefinitions, sort) : rows;
          if (width > 0 && Number.isSafeInteger(height) && height >= 1) {
            table.setColumns(taskColumns(width));
            const budget = Math.max(0, height - screenChromeHeight);
            pages = fitTablePages(table, ordered, width, budget);
            pageCount = pages.length;
            page = Math.min(page, pageCount - 1);
          }
          prepareLines();
        };
        const invalidate = () => {
          if (closed) return;
          table.invalidate();
          prepareLines();
        };
        prepareViewport = (nextWidth, nextHeight) => {
          const effectiveWidth = screenWidth(nextWidth);
          const effectiveHeight = screenHeight(nextHeight);
          if (closed || (width === effectiveWidth && Object.is(height, effectiveHeight))) return;
          width = effectiveWidth;
          height = effectiveHeight;
          preparePages();
        };
        preparePages();

        // Keep measurement aligned with host margin clamping on first draw and resize.
        return {
          render: () => lines.slice(),
          invalidate,
          handleInput: data => {
            if (closed) return;
            if (keybindings.matches(data, "tui.select.cancel")) {
              closed = true;
              done();
              return;
            }
            if (keybindings.matches(data, "tui.select.pageUp")) page = Math.max(0, page - 1);
            else if (keybindings.matches(data, "tui.select.pageDown")) page = Math.min(pageCount - 1, page + 1);
            else if (matchesKey(data, "s")) {
              sortIndex = (sortIndex + 1) % sorts.length;
              page = 0;
              preparePages();
              tui.requestRender();
              return;
            } else return;
            prepareLines();
            tui.requestRender();
          },
          dispose: () => { closed = true; },
        };
      }, {
        overlay: true,
        overlayOptions: {
          width: taskReadingWidth, maxHeight: "100%", margin: screenMargin, anchor: "center",
          visible: (width, height) => { prepareViewport(width, height); return true; },
        },
      });
      ctx.ui.notify("Table screen closed", "info");
    },
  });
}
