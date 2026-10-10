import type { RowSortOptions, TableColumn } from "./types.js";

/**
 * Sort a copy by underlying rows, preserving input order for ties in either direction.
 * Throws for unknown column IDs or columns without a comparator; never uses value().
 */
export function sortRows<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  { columnId, direction }: RowSortOptions,
): Row[] {
  const column = columns.find(column => column.id === columnId);
  if (!column) throw new Error(`Unknown sort column ID: "${columnId}"`);
  const compare = column.compare;
  if (!compare) throw new Error(`Sort column "${columnId}" has no comparator`);
  // Array.sort is stable; reversing the comparison (not the result) preserves ties.
  return [...rows].sort(direction === "descending" ? (a, b) => -compare(a, b) : compare);
}
