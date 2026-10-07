import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import { normalizeCellText } from "./cell-text.js";
import type { TableOptions } from "./types.js";

/** Shared plain-text renderer. Width allocation and overflow policies follow in Stage 2. */
export function renderTable<Row>(
  options: TableOptions<Row>,
  width: number,
): string[] {
  if (!Number.isSafeInteger(width) || width < 0) {
    throw new RangeError("Table render width must be a nonnegative safe integer.");
  }
  if (width === 0 || options.columns.length === 0) return [];

  const padding = options.padding ?? 1;
  if (!Number.isSafeInteger(padding) || padding < 0) {
    throw new RangeError("Table padding must be a nonnegative safe integer.");
  }
  const widths = options.columns.map((column) => {
    if (column.width === undefined || !Number.isSafeInteger(column.width) || column.width <= 0) {
      throw new RangeError("Stage 1 requires a positive explicit width for every column.");
    }
    return column.width;
  });
  const requiredWidth = widths.reduce(
    (total, contentWidth) => total + contentWidth + 2 * padding,
    0,
  );
  if (requiredWidth > width) {
    return [sliceByColumn(`Table needs at least ${requiredWidth} columns`, 0, width, true)];
  }

  const edge = " ".repeat(padding);
  const output: string[] = [];
  const appendRow = (values: readonly string[]): void => {
    const cells = values.map((value) => value.split("\n"));
    const height = cells.reduce((maximum, cell) => Math.max(maximum, cell.length), 1);
    for (let lineIndex = 0; lineIndex < height; lineIndex++) {
      output.push(cells.map((cell, columnIndex) => {
        const contentWidth = widths[columnIndex]!;
        const text = sliceByColumn(cell[lineIndex] ?? "", 0, contentWidth, true);
        const fill = " ".repeat(contentWidth - visibleWidth(text));
        const aligned = options.columns[columnIndex]!.align === "right"
          ? fill + text
          : text + fill;
        return edge + aligned + edge;
      }).join(""));
    }
  };

  if (options.showHeader !== false) {
    appendRow(options.columns.map((column) => normalizeCellText(column.header)));
  }
  for (const row of options.rows) {
    appendRow(options.columns.map((column) => normalizeCellText(column.value(row))));
  }
  return output;
}
