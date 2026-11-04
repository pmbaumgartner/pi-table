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
  private prepared: { width: number; layout: ReturnType<typeof prepareTable<Row>> } | undefined;
  private metadata: ReturnType<ReturnType<typeof prepareTable<Row>>> | undefined;
  private lines: string[] | undefined;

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
      const layout = prepareTable(this.options, width);
      this.prepared = { width, layout };
      this.metadata = undefined;
      this.lines = undefined;
    }
    return (this.metadata ??= this.prepared.layout(this.options.window));
  }

  /** Integer width 0–10,000 terminal cells; zero width renders nothing. */
  render = (width: number): string[] => {
    const metadata = this.layout(width);
    return (this.lines ??= metadata.render(this.options.theme)).slice();
  };

  /** Styling-free query for honest half-open bounds of complete rows at this width. */
  getWindow = (width: number): TableWindowInfo => ({ ...this.layout(width).window });

  /** Styling-free metadata query; may evaluate accessors and prepare the full dataset. */
  measure = (width: number): TableMeasurement => ({
    hiddenColumns: this.layout(width).hiddenColumns.map(column => ({ ...column })),
  });

  setWindow(window: TableWindow | undefined): void {
    const { window: previous, ...options } = this.options;
    const next = { ...options, ...(window === undefined ? {} : { window: { ...window } }) };
    validateOptions(next);
    this.options = next;
    this.metadata = undefined;
    this.lines = undefined;
  }

  invalidate = (): void => {
    this.prepared = undefined;
    this.metadata = undefined;
    this.lines = undefined;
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
    this.lines = undefined;
  }
}
