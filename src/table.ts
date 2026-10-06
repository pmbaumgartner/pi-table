import type { Component } from "@earendil-works/pi-tui";
import { renderTable } from "./render.js";
import type { TableColumn, TableOptions, TableTheme } from "./types.js";

/**
 * Component scaffold. Rendering is intentionally unimplemented (PLAN.md Stage 1).
 * The host owns redraw scheduling. Methods retain their binding in host wrappers.
 */
export class Table<Row> implements Component {
  private options: TableOptions<Row>;

  constructor(options: TableOptions<Row>) {
    this.options = { ...options };
  }

  render = (width: number): string[] => renderTable(this.options, width);

  invalidate = (): void => {
    // No cache yet. Add invalidation alongside caching in Stage 4.
  };

  setRows(rows: readonly Row[]): void {
    this.options = { ...this.options, rows };
    this.invalidate();
  }

  setColumns(columns: readonly TableColumn<Row>[]): void {
    this.options = { ...this.options, columns };
    this.invalidate();
  }

  setTheme(theme: TableTheme<Row>): void {
    this.options = { ...this.options, theme };
    this.invalidate();
  }
}
