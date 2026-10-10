import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, matchesKey, Text } from "@earendil-works/pi-tui";
import { createTaskTable, taskTableView } from "./task-table.js";
import type { Task } from "./task-table.js";

/** Build first, then load with pi --extension ./examples/custom-screen.ts. */
export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Inspect 24 tasks with host-owned paging and sorting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;

      await ctx.ui.custom<void>((tui, _theme, keybindings, done) => {
        const rows: Task[] = Array.from({ length: 24 }, (_, index) => ({
          name: `Task ${String(index + 1).padStart(2, "0")}`,
          status: index % 3 === 0 ? "Running" : index % 3 === 1 ? "Queued" : "Done",
          seconds: (index * 7) % 31,
        }));
        const pageSize = 6;
        const pageCount = Math.ceil(rows.length / pageSize);
        let page = 0;
        let byTime = false;
        let closed = false;
        const table = createTaskTable(() => ctx.ui.theme);
        const panel = new Container();
        const caption = new Text("", 0, 0);
        panel.addChild(caption);
        panel.addChild(taskTableView(table));
        const closeKeys = keybindings.getKeys("tui.select.cancel").join(" / ");
        const previousKeys = keybindings.getKeys("tui.select.pageUp").join(" / ");
        const nextKeys = keybindings.getKeys("tui.select.pageDown").join(" / ");
        panel.addChild(new Text(`${previousKeys} / p: previous · ${nextKeys} / n: next · s: sort · ${closeKeys}: close`, 0, 0));
        const update = () => {
          // Sorting and slicing are domain transformations, not table features.
          const ordered = byTime ? [...rows].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name)) : rows;
          table.setRows(ordered.slice(page * pageSize, (page + 1) * pageSize));
          caption.setText(`Task inspection · page ${page + 1}/${pageCount} · ${byTime ? "time descending" : "task order"}`);
        };
        update();

        // Only this host wrapper owns input and completion; Table is display-only.
        return {
          render: width => width === 0 ? [] : panel.render(width),
          invalidate: () => panel.invalidate(),
          handleInput: data => {
            if (closed) return;
            if (keybindings.matches(data, "tui.select.cancel")) {
              closed = true;
              done();
              return;
            }
            // Fullscreen Pi owns unmodified PageUp/PageDown for viewport scrolling.
            // Printable alternatives keep this non-overlay screen navigable there.
            if (keybindings.matches(data, "tui.select.pageUp") || matchesKey(data, "p")) page = Math.max(0, page - 1);
            else if (keybindings.matches(data, "tui.select.pageDown") || matchesKey(data, "n")) page = Math.min(pageCount - 1, page + 1);
            else if (matchesKey(data, "s")) {
              byTime = !byTime;
              page = 0;
            } else return;
            update();
            tui.requestRender();
          },
          // No timers/subscriptions here. Disposal prevents late input completing twice.
          dispose: () => { closed = true; },
        };
      });
      ctx.ui.notify("Table screen closed", "info");
    },
  });
}
