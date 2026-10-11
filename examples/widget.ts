import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import { createTaskTable, liveTasks, taskTableView } from "./task-table.js";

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
        const table = createTaskTable(() => ctx.ui.theme);
        const panel = new Container();
        panel.addChild(taskTableView(table, () => ctx.ui.theme));
        let tick = 0;
        const timer = setInterval(() => {
          // setRows invalidates; existing styling callbacks read the active Pi host theme.
          table.setRows(liveTasks(++tick));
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
