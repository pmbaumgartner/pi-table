import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Table, type TableColumn } from "@pmbaumgartner/pi-table";

interface Row {
  step: number;
  status: string;
}
const columns: readonly TableColumn<Row>[] = [
  { id: "step", header: "Step", value: row => row.step, align: "right" },
  { id: "status", header: "Status", value: row => row.status },
];

/** Load explicitly with Pi -e; importing the library registers nothing. */
export default function updatingTable(pi: ExtensionAPI): void {
  let step = 0;
  let table: Table<Row> | undefined;
  let requestRender: (() => void) | undefined;
  const release = (): void => {
    table = undefined;
    requestRender = undefined;
    step = 0;
  };
  pi.on("session_start", release);
  pi.on("session_shutdown", release);
  pi.registerCommand("packed-table", {
    description: "Update the packed-consumer table; use clear to remove it",
    // Pi command handlers must return a Promise, even for synchronous updates.
    // eslint-disable-next-line @typescript-eslint/require-await
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") return;
      if (args.trim() === "clear") {
        ctx.ui.setWidget("packed-consumer.table", undefined);
        release();
        return;
      }
      step += 1;
      if (table && requestRender) {
        // Update the same already-mounted component, then ask the Pi host to redraw.
        table.setRows([{ step, status: "Updated" }]);
        requestRender();
        return;
      }
      ctx.ui.setWidget("packed-consumer.table", tui => {
        table = new Table<Row>({
          columns,
          rows: [{ step, status: "Updated" }],
          border: "rounded",
          theme: {
            header: text => ctx.ui.theme.style(text, { bold: true }),
            border: text => ctx.ui.theme.fg("border", text),
          },
        });
        requestRender = () => tui.requestRender();
        return table;
      });
    },
  });
}
