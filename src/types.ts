/**
 * Supports sizing, alignment, wrapping/ellipsis, borders and empty messages.
 * Styling callbacks run after layout.
 */
export type CellValue = string | number | boolean | null | undefined;
export type Alignment = "left" | "center" | "right";
export type CellOverflow = "wrap" | "ellipsis";
export type BorderStyle = "none" | "square" | "rounded" | "ascii";

export type SortDirection = "ascending" | "descending";

export interface RowSortOptions {
  columnId: string;
  direction: SortDirection;
}

interface ColumnDefinition<Row> {
  id: string;
  header: string;
  /** Finite importance, default 0. Lower drops first; ties drop rightmost first.
   * The first highest-priority column is primary and is never dropped. */
  priority?: number;
  /** Pure synchronous accessor; external dependency changes require invalidation. */
  value: (row: Row) => CellValue;
  /** Pure synchronous row comparator for sortRows; Table ignores this metadata. */
  compare?: (a: Row, b: Row) => number;
  align?: Alignment;
  /** Default wrap; ellipsis truncates each explicit line with Pi's default ... . */
  overflow?: CellOverflow;
}

/** Fixed column content width or automatic sizing, never both. */
export type TableColumn<Row> = ColumnDefinition<Row> &
  (
    | {
        /** Positive safe integer column content width in terminal cells, excluding padding. */
        width: number;
        minWidth?: never;
        maxWidth?: never;
        grow?: never;
      }
    | {
        width?: never;
        /** Automatic minimum: positive safe integer, default 1. */
        minWidth?: number;
        /** Automatic cap: positive safe integer >= minimum; absent means uncapped. */
        maxWidth?: number;
        /** Finite nonnegative surplus weight (default 1); zero still gets natural sizing. */
        grow?: number;
      }
  );

export interface CellContext<Row> {
  row: Row;
  /** Zero-based table row index in the table's current rows. */
  rowIndex: number;
  columnId: string;
}

/**
 * Trusted synchronous, side-effect-free terminal styling (SGR) callbacks;
 * preserve visible text/width. No cursor actions, OSC or other terminal commands.
 * Called after layout on full aligned/padded segments, including multiline fillers.
 * Empty messages have no row context. Callbacks must close their own attributes;
 * no full SGR resets are added.
 */
export interface TableTheme<Row> {
  header?: (text: string, columnId: string) => string;
  border?: (text: string) => string;
  cell?: (text: string, context: CellContext<Row>) => string;
  /** Each ellipsized message line, including interior filler for bordered tables. */
  emptyText?: (text: string) => string;
}

export interface TableOptions<Row> {
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  /** Default none; square or rounded Unicode grids, or ASCII + - |. */
  border?: BorderStyle;
  showHeader?: boolean;
  /** Rules between logical data rows, not wrapped lines; default false. */
  showRowSeparators?: boolean;
  /** Nonnegative safe integer gap between unbordered columns; per-side cell padding with borders. Default 1. */
  padding?: number;
  /** Distribute surplus after natural sizing; default false (content-sized). */
  expand?: boolean;
  /** Zero-row message, default "No rows"; empty normalized text suppresses it. */
  emptyText?: string;
  theme?: TableTheme<Row>;
  /** Whole-row vertical viewport; sizing always uses every supplied row. */
  window?: TableWindow;
}

/** Responsive metadata at the exact width passed to render; no disclosure line is added. */
export interface TableMeasurement {
  /** Hidden columns in definition order, with their original header text. */
  hiddenColumns: { id: string; header: string }[];
}

export interface TableWindow {
  /** Nonnegative safe integer row index, clamped to the last row (or zero when empty). */
  offset: number;
  /** Nonnegative safe integer line budget for the entire table, including header and rules. */
  maxHeight: number;
  /** Nonnegative safe integer target; out-of-range ignored, oversized targets show no rows. */
  keepVisible?: number;
}

/** Half-open dataset row bounds, not physical lines. No partial rows are reported. */
export interface TableWindowInfo {
  start: number;
  end: number;
  total: number;
  status: "ready" | "too-narrow" | "hidden";
}
