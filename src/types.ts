/** Public API draft; see PLAN.md before treating these types as stable. */
export type CellValue = string | number | boolean | null | undefined;
export type Alignment = "left" | "center" | "right";
export type CellOverflow = "wrap" | "ellipsis";
export type BorderStyle = "none" | "simple" | "rounded" | "ascii";

export interface TableColumn<Row> {
  id: string;
  header: string;
  value: (row: Row) => CellValue;
  /** Content width in terminal columns, excluding padding and borders. */
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  grow?: number;
  align?: Alignment;
  overflow?: CellOverflow;
}

export interface CellContext<Row> {
  row: Row;
  rowIndex: number;
  columnId: string;
}

/** Callbacks must preserve visible content and width. */
export interface TableTheme<Row> {
  header?: (text: string, columnId: string) => string;
  border?: (text: string) => string;
  cell?: (text: string, context: CellContext<Row>) => string;
}

export interface TableOptions<Row> {
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  border?: BorderStyle;
  showHeader?: boolean;
  showRowSeparators?: boolean;
  padding?: number;
  expand?: boolean;
  emptyText?: string;
  theme?: TableTheme<Row>;
}
