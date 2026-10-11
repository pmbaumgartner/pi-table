import type { RowSelectionChange, RowSelectionOptions, SelectedRow } from "./types.js";

/** Initially unselected synchronous controller; extensions own eligibility and actions. */
export class RowSelectionController<Row> {
  private rows: SelectedRow<Row>[];
  private selected: SelectedRow<Row> | null = null;
  private readonly getRowId: (row: Row) => string;
  private readonly onSelectionChange: RowSelectionOptions<Row>["onSelectionChange"];

  constructor(options: RowSelectionOptions<Row>) {
    this.getRowId = options.getRowId;
    this.onSelectionChange = options.onSelectionChange;
    this.rows = this.snapshotRows(options.rows);
  }

  /** Fresh descriptor snapshot retaining the original domain row reference. */
  getSelected(): SelectedRow<Row> | null {
    return this.selected === null ? null : { ...this.selected };
  }

  /**
   * Snapshot order/IDs atomically, preserving surviving identity and clearing removed IDs.
   * Replace row objects to observe domain updates; invalid rows leave state intact.
   */
  setRows(rows: readonly Row[]): void {
    const replacement = this.snapshotRows(rows);
    const current =
      this.selected === null
        ? null
        : (replacement.find(row => row.id === this.selected?.id) ?? null);
    this.rows = replacement;
    this.commit(current, "rows");
  }

  /** Select a known ID or clear with null; unknown IDs throw without changing state. */
  select(id: string | null): void {
    const current = id === null ? null : this.rows.find(row => row.id === id);
    if (current === undefined) throw new Error(`Unknown row ID: "${id}"`);
    this.commit(current, "programmatic");
  }

  /** Clamp at endpoints; unselected next/previous enters at first/last. Empty is a no-op. */
  move(direction: "previous" | "next"): void {
    if (this.rows.length === 0) return;
    const index =
      this.selected === null
        ? direction === "next"
          ? 0
          : this.rows.length - 1
        : Math.max(
            0,
            Math.min(
              this.rows.length - 1,
              this.selected.rowIndex + (direction === "next" ? 1 : -1),
            ),
          );
    this.commit(this.rows[index]!, "navigation");
  }

  /** Choose the first row; empty datasets are a no-op. */
  first(): void {
    if (this.rows.length > 0) this.commit(this.rows[0]!, "navigation");
  }

  /** Choose the last row; empty datasets are a no-op. */
  last(): void {
    if (this.rows.length > 0) this.commit(this.rows[this.rows.length - 1]!, "navigation");
  }

  private snapshotRows(rows: readonly Row[]): SelectedRow<Row>[] {
    const ids = new Set<string>();
    return [...rows].map((row, rowIndex) => {
      const id = this.getRowId(row);
      if (typeof id !== "string" || id.length === 0) {
        throw new Error("Row IDs must be nonempty strings");
      }
      if (ids.has(id)) throw new Error(`Duplicate row ID: "${id}"`);
      ids.add(id);
      return { id, row, rowIndex };
    });
  }

  private commit(
    current: SelectedRow<Row> | null,
    reason: RowSelectionChange<Row>["reason"],
  ): void {
    const previous = this.selected;
    if (
      previous?.id === current?.id &&
      Object.is(previous?.row, current?.row) &&
      previous?.rowIndex === current?.rowIndex
    )
      return;
    this.selected = current;
    this.onSelectionChange?.({
      previous: previous === null ? null : { ...previous },
      current: this.getSelected(),
      reason,
    });
  }
}
