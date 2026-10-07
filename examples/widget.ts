import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import { createTaskTable } from "./task-table.js";

/**
 * Build the library first: npm run build.
 * Run with: pi --extension ./examples/widget.ts
 */
export default function widgetExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-demo", {
    description: "Show the fixed-width table widget (clear to remove)",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") return;
      if (args.trim() === "clear") {
        ctx.ui.setWidget("table-demo", undefined);
        return;
      }

      ctx.ui.setWidget("table-demo", (_tui, _theme) => {
        const table = createTaskTable(() => ctx.ui.theme);
        const panel = new Container();
        panel.addChild(table);
        return panel;
      });
    },
  });
}
