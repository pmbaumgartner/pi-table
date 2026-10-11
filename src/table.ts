import type { Component } from "@earendil-works/pi-tui";
import { validateOptions } from "./layout.js";
import { renderTable } from "./render.js";
import type {
  TableColumn,
  TableMeasurement,
  TableOptions,
  TableSelectionPresentation,
  TableTheme,
} from "./types.js";

/**
 * Content-sized table component with optional styling callbacks.
 * The extension owns redraw scheduling. Methods retain their binding in extension wrappers.
 */
export class Table<Row> implements Component {
  private options: TableOptions<Row>;
  private cache: { width: number; lines: string[]; measurement: TableMeasurement } | undefined;

  constructor(options: TableOptions<Row>) {
    validateOptions(options);
    this.options = {
      ...options,
      ...(options.selection === undefined ? {} : { selection: { ...options.selection } }),
    };
  }

  private layout(width: number) {
    if (this.cache?.width !== width) {
      const result = renderTable(this.options, width);
      this.cache = { width, ...result };
    }
    return this.cache;
  }

  render = (width: number): string[] => this.layout(width).lines.slice();

  /** Shares render caching and invalidation; returns independent metadata. */
  measure = (width: number): TableMeasurement => {
    const measurement = this.layout(width).measurement;
    return { ...measurement, rows: measurement.rows.map(row => ({ ...row })) };
  };

  invalidate = (): void => {
    this.cache = undefined;
  };

  /** Fully replaces configuration; omitted optional settings return to defaults. */
  setOptions(options: TableOptions<Row>): void {
    const next = {
      ...options,
      ...(options.selection === undefined ? {} : { selection: { ...options.selection } }),
    };
    validateOptions(next);
    this.options = next;
    this.invalidate();
  }

  setSelection(selection: TableSelectionPresentation | undefined): void {
    const { selection: previous, ...options } = this.options;
    const next = {
      ...options,
      ...(selection === undefined ? {} : { selection: { ...selection } }),
    };
    validateOptions(next);
    this.options = next;
    this.invalidate();
  }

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
