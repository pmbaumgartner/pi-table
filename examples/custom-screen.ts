import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey, Text, truncateToWidth } from "@earendil-works/pi-tui";
import { createTaskTable, taskColumns } from "./task-table.js";
import type { Task } from "./task-table.js";
import { fitTablePages } from "./height-paging.js";

/** Build first, then load with pi --extension ./examples/custom-screen.ts. */
export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Inspect 24 tasks with height-budgeted paging and sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;

      await ctx.ui.custom<void>((tui, _theme, keybindings, done) => {
        const rows: Task[] = Array.from({ length: 24 }, (_, index) => ({
          name: `Task ${String(index + 1).padStart(2, "0")}${index === 6 ? "\nMultiline task detail" : ""}`,
          status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
          seconds: (index * 7) % 31,
        }));
        let page = 0;
        let pageCount = 1;
        let byTime = false;
        let closed = false;
        const table = createTaskTable(() => ctx.ui.theme);
        const closeKeys = keybindings.getKeys("tui.select.cancel").join(" / ");
        const controls = new Text(`q: close (${closeKeys})\nn/p: next/previous · s: sort`, 0, 0);
        let layout: { width: number; height: number; lines: string[] } | undefined;
        const invalidate = () => { layout = undefined; table.invalidate(); controls.invalidate(); };

        // A margin-free, full-terminal managed overlay has a verified height budget.
        // Ordinary custom screens do not: terminal height is NOT their allocation.
        return {
          render: width => {
            if (width === 0) return [];
            const height = tui.terminal.rows;
            if (layout?.width === width && layout.height === height) return layout.lines.slice();
            const close = width < 8 ? "q" : "q: close";
            if (!Number.isSafeInteger(height) || height < 1) {
              return [width < 8 ? close : truncateToWidth("q: close · host height unavailable", width)];
            }
            const hints = controls.render(width);
            const tableBudget = height - 1 - hints.length; // one-line caption
            const ordered = byTime ? [...rows].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name)) : rows;
            table.setColumns(taskColumns(width));
            const pages = fitTablePages(table, ordered, width, Math.max(0, tableBudget));
            pageCount = pages.length;
            page = Math.min(page, pageCount - 1);
            const selected = pages[page]!;
            const caption = truncateToWidth(`Task inspection · page ${page + 1}/${pageCount} · ${byTime ? "time descending" : "task order"}`, width);
            let lines: string[];
            if (tableBudget < 1) {
              // Never split a logical row or let the host clip away recovery input.
              lines = [close];
              if (height >= 2) lines.push(truncateToWidth("Resize to view tasks", width));
            } else {
              table.setRows(ordered.slice(selected.start, selected.end));
              const body = selected.fits ? table.render(width)
                : [truncateToWidth("Row cannot fit; resize or n/p", width)];
              lines = [caption, ...body, ...hints];
            }
            layout = { width, height, lines };
            return lines.slice();
          },
          invalidate,
          handleInput: data => {
            if (closed) return;
            if (keybindings.matches(data, "tui.select.cancel") || matchesKey(data, "q")) {
              closed = true;
              done();
              return;
            }
            if (keybindings.matches(data, "tui.select.pageUp") || matchesKey(data, "p")) page = Math.max(0, page - 1);
            else if (keybindings.matches(data, "tui.select.pageDown") || matchesKey(data, "n")) page = Math.min(pageCount - 1, page + 1);
            else if (matchesKey(data, "s")) {
              byTime = !byTime;
              page = 0;
            } else return;
            invalidate();
            tui.requestRender();
          },
          dispose: () => { closed = true; },
        };
      }, {
        overlay: true,
        overlayOptions: { width: "100%", maxHeight: "100%", margin: 0, anchor: "top-left" },
      });
      ctx.ui.notify("Table screen closed", "info");
    },
  });
}
