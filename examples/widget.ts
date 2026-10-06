import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { Table } from "../src/index.js";

type Task = { name: string; status: string; seconds: number };

/**
 * Compile-checked integration scaffold. Currently shows a scaffold notice.
 * After Stage 1, replace the notice with the Table component below.
 * Run with: pi --extension ./examples/widget.ts
 */
export default function widgetExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-demo", {
    description: "Open the table-component development example",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") return;
      if (args.trim() === "clear") {
        ctx.ui.setWidget("table-demo", undefined);
        return;
      }

      ctx.ui.setWidget("table-demo", (_tui, _theme) => {
        const table = new Table<Task>({
          columns: [
            { id: "name", header: "Task", value: row => row.name, width: 20 },
            { id: "status", header: "Status", value: row => row.status, width: 12 },
            { id: "time", header: "Time", value: row => `${row.seconds}s`, width: 8, align: "right" },
          ],
          rows: [
            { name: "Build", status: "Running", seconds: 12 },
            { name: "Tests", status: "Queued", seconds: 0 },
          ],
          theme: {
            header: text => ctx.ui.theme.fg("accent", text),
            border: text => ctx.ui.theme.fg("muted", text),
          },
        });

        const panel = new Container();
        panel.addChild(new Text("Table renderer pending — see PLAN.md Stage 1.", 0, 0));
        // Stage 1: replace the notice above with panel.addChild(table).
        // Future data updates: table.setRows(nextTasks); _tui.requestRender();
        // Keep the drafted component type-checked without rendering the stub.
        void table;
        return panel;
      });
    },
  });
}
