import type { Table } from "@local/pi-table";

export interface TablePage {
  start: number;
  end: number;
  fits: boolean;
}

/** Extension policy: fit complete rows, measuring each candidate at its own widths.
 * Deliberately bounded to small inspection datasets; not virtualization.
 * Mutates an example-local probe table, never the displayed table.
 */
export function fitTablePages<Row>(
  probe: Table<Row>,
  rows: readonly Row[],
  width: number,
  height: number,
): TablePage[] {
  const pages: TablePage[] = [];
  for (let start = 0; start < rows.length;) {
    let end = start;
    for (let candidate = start + 1; candidate <= rows.length; candidate++) {
      probe.setRows(rows.slice(start, candidate));
      const measured = probe.measure(width);
      // Natural column sizing can change between candidates; height is not monotonic.
      if (measured.status === "ready" && measured.height <= height) end = candidate;
    }
    const fits = end > start;
    if (!fits) end = start + 1;
    pages.push({ start, end, fits });
    start = end;
  }
  return pages;
}
