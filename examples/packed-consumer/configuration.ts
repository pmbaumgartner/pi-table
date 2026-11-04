import type { Component } from "@earendil-works/pi-tui";
import { Table, type TableOptions } from "@pmbaumgartner/pi-table";

type Row = { text: string };
const options: TableOptions<Row> = {
  columns: [{ id: "text", header: "Text", value: row => row.text }],
  rows: [{ text: "Updated" }],
  border: "rounded",
  padding: 0,
  expand: true,
  showHeader: false,
  showRowSeparators: true,
  emptyText: "Nothing here",
  theme: { cell: text => text },
};
const table = new Table<Row>({ columns: options.columns, rows: [] });
table.replaceOptions(options);
// Full replacement resets presentation defaults and removes the theme.
table.replaceOptions({ columns: options.columns, rows: [] });
const component: Component = table;
component.render(40);
