import type { Component } from "@earendil-works/pi-tui";
import { validateOptions } from "./layout.js";
import { renderTable } from "./render.js";
import type { TableColumn, TableOptions, TableTheme } from "./types.js";

/**
 * Content-sized table component with optional structural styling.
 * The host owns redraw scheduling. Methods retain their binding in host wrappers.
 */
export class Table<Row> implements Component {
  private options: TableOptions<Row>;
  private cache: { width: number; lines: string[] } | undefined;

  constructor(options: TableOptions<Row>) {
    validateOptions(options);
    this.options = { ...options };
  }

  render = (width: number): string[] => {
    if (this.cache?.width !== width) {
      const lines = renderTable(this.options, width);
      this.cache = { width, lines };
    }
    return this.cache.lines.slice();
  };

  invalidate = (): void => {
    this.cache = undefined;
  };

  setRows(rows: readonly Row[]): void {
    this.options = { ...this.options, rows };
    this.invalidate();
  }

  setColumns(columns: readonly TableColumn<Row>[]): void {
    validateOptions({ ...this.options, columns });
    this.options = { ...this.options, columns };
    this.invalidate();
  }

  setTheme(theme: TableTheme<Row>): void {
    this.options = { ...this.options, theme };
    this.invalidate();
  }
}
