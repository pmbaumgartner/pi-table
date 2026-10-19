import type { Component } from "@earendil-works/pi-tui";
import { validateOptions } from "./layout.js";
import { prepareTable } from "./render.js";
import type {
  TableColumn,
  TableOptions,
  TableMeasurement,
  TableTheme,
  TableWindow,
  TableWindowInfo,
} from "./types.js";

/** Content-sized table. The extension owns input and redraw scheduling. */
export class Table<Row> implements Component {
  private options: TableOptions<Row>;
  private prepared: { width: number; render: ReturnType<typeof prepareTable<Row>> } | undefined;
  private cache: ({ lines: string[]; window: TableWindowInfo } & TableMeasurement) | undefined;

  constructor(options: TableOptions<Row>) {
    validateOptions(options);
    this.options = this.snapshot(options);
  }

  private snapshot(options: TableOptions<Row>): TableOptions<Row> {
    return {
      ...options,
      ...(options.window === undefined ? {} : { window: { ...options.window } }),
    };
  }

  private layout(width: number) {
    if (this.prepared?.width !== width) {
      const render = prepareTable(this.options, width);
      this.prepared = { width, render };
      this.cache = undefined;
    }
    return (this.cache ??= this.prepared.render({
      theme: this.options.theme,
      window: this.options.window,
    }));
  }

  render = (width: number): string[] => this.layout(width).lines.slice();

  /** Honest half-open bounds of the complete rows rendered at this width. */
  getWindow = (width: number): TableWindowInfo => ({ ...this.layout(width).window });

  /** Responsive metadata shares render's width-specific layout cache. */
  measure = (width: number): TableMeasurement => ({
    hiddenColumns: this.layout(width).hiddenColumns.map(column => ({ ...column })),
  });

  setWindow(window: TableWindow | undefined): void {
    const { window: previous, ...options } = this.options;
    const next = { ...options, ...(window === undefined ? {} : { window: { ...window } }) };
    validateOptions(next);
    this.options = next;
    this.cache = undefined;
  }

  invalidate = (): void => {
    this.prepared = undefined;
    this.cache = undefined;
  };

  /** Fully replaces configuration; omitted optional settings return to defaults. */
  replaceOptions(options: TableOptions<Row>): void {
    validateOptions(options);
    this.options = this.snapshot(options);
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
    this.cache = undefined;
  }
}
