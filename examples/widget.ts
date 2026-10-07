import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import { createTaskTable, liveTasks, taskTheme } from "./task-table.js";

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
    description: "Show simulated live task status (clear to stop and remove)",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") return;
      cleanup();
      if (args.trim() === "clear") {
        ctx.ui.setWidget("table-demo", undefined);
        return;
      }

      ctx.ui.setWidget("table-demo", (tui, _theme) => {
        const table = createTaskTable(() => ctx.ui.theme);
        const panel = new Container();
        panel.addChild(table);
        let tick = 0;
        const timer = setInterval(() => {
          // Setters invalidate but do not redraw: batch, then request once.
          table.setRows(liveTasks(++tick));
          table.setTheme(taskTheme(() => ctx.ui.theme));
          tui.requestRender();
        }, 1000);
        let disposed = false;
        const dispose = () => {
          if (disposed) return;
          disposed = true;
          clearInterval(timer);
        };
        stop = dispose;
        return {
          render: width => panel.render(width),
          invalidate: () => panel.invalidate(),
          dispose,
        };
      });
    },
  });
}
