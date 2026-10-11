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
  selected: boolean;
  selectionFocused: boolean;
}

/** Fresh descriptor snapshot; row retains its original reference, not a deep clone. */
export interface SelectedRow<Row> {
  readonly id: string;
  readonly row: Row;
  /** Zero-based dataset row index in the full current ordered/filtered dataset. */
  readonly rowIndex: number;
}

export interface RowSelectionChange<Row> {
  readonly previous: SelectedRow<Row> | null;
  readonly current: SelectedRow<Row> | null;
  readonly reason: "navigation" | "programmatic" | "rows";
}

export interface RowSelectionOptions<Row> {
  /** Order and IDs are snapshotted; domain row references are retained. */
  rows: readonly Row[];
  /** Pure synchronous accessor returning stable, unique, nonempty string IDs. */
  getRowId: (row: Row) => string;
  /**
   * Synchronous after commit; exceptions propagate without rollback.
   * Must not synchronously mutate this controller. Descriptors are fresh snapshots;
   * replace row objects and call setRows for updates (in-place mutation emits nothing).
   */
  onSelectionChange?: (event: RowSelectionChange<Row>) => void;
}

/** Visual selection for the table's current rows, independent of controller identity. */
export interface TableSelectionPresentation {
  /** Zero-based table row index; out-of-range indices select nothing. */
  rowIndex: number | null;
  focused: boolean;
}

export interface SelectionMarkerContext<Row> {
  row: Row;
  /** Zero-based table row index in the table's current rows. */
  rowIndex: number;
  focused: boolean;
}

/**
 * Trusted synchronous, side-effect-free terminal styling (SGR) callbacks;
 * preserve visible text/width. No cursor actions, OSC or other terminal commands.
 * Called after layout on full aligned/padded segments, including multiline fillers.
 * Empty messages have no row context. Callbacks must close their own attributes;
 * no full SGR resets are added.
 */
export interface TableTheme<Row> {
  selectionMarker?: (text: string, context: SelectionMarkerContext<Row>) => string;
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
  /** Nonnegative safe integer spaces per side, default 1. */
  padding?: number;
  /** Distribute surplus after natural sizing; default false (content-sized). */
  expand?: boolean;
  /** Zero-row message, default "No rows"; empty normalized text suppresses it. */
  emptyText?: string;
  theme?: TableTheme<Row>;
  /** Reserves a two-terminal-cell gutter, including when no row is selected. */
  selection?: TableSelectionPresentation;
}

/** Zero-based half-open physical content line range for one logical data row. */
export interface TableRowRange {
  start: number;
  end: number;
}

/** Layout at a render width; rules and messages count as table overhead, not row content. */
export interface TableMeasurement {
  height: number;
  headerHeight: number;
  /** Non-header/non-data-row lines: borders, separators, empty messages or width notices. */
  tableOverheadHeight: number;
  rows: TableRowRange[];
  status: "ready" | "too-narrow" | "hidden";
}
