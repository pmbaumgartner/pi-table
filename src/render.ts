import {
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
  allocateWidths,
  MAX_WIDTH,
  requiredWidth,
  selectColumns,
  validateOptions,
} from "./layout.js";
import { normalizeCellText } from "./cell-text.js";
import type { TableMeasurement, TableOptions, TableWindowInfo } from "./types.js";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Pi's wrapper can emit an over-width line for a glyph wider than the column.
// Replace only such indivisible glyphs with "?", retaining all later text.
function wrapLine(text: string, width: number): string[] {
  const representable = Array.from(graphemes.segment(text), ({ segment }) =>
    visibleWidth(segment) > width ? "?" : segment,
  ).join("");
  return wrapTextWithAnsi(representable, width);
}

function ellipsize(text: string, width: number): string {
  // Pi truncation adds SGR resets even to plain input; measurement stays literal.
  return normalizeCellText(truncateToWidth(text, width));
}

/** Prepare full-dataset sizing once; style and emit only the requested row window. */
export function prepareTable<Row>(options: TableOptions<Row>, width: number) {
  let hiddenColumns: TableMeasurement["hiddenColumns"] = [];
  const unavailable =
    (status: TableWindowInfo["status"], lines: string[]) => (presentation: TableOptions<Row>) => ({
      lines: presentation.window && lines.length > presentation.window.maxHeight ? [] : lines,
      window: { start: 0, end: 0, total: options.rows.length, status },
      hiddenColumns,
    });
  if (!Number.isInteger(width) || width < 0 || width > MAX_WIDTH) {
    throw new RangeError(`Table render width must be an integer between 0 and ${MAX_WIDTH}.`);
  }
  validateOptions(options);
  if (width === 0 || options.columns.length === 0) {
    return unavailable("hidden", []);
  }
  const padding = options.padding ?? 1;
  const border = options.border ?? "none";
  const glyphs =
    border === "none"
      ? undefined
      : border === "ascii"
        ? {
            horizontal: "-",
            vertical: "|",
            top: ["+", "+", "+"],
            middle: ["+", "+", "+"],
            bottom: ["+", "+", "+"],
            up: "+",
          }
        : {
            horizontal: "─",
            vertical: "│",
            top: border === "rounded" ? ["╭", "┬", "╮"] : ["┌", "┬", "┐"],
            middle: ["├", "┼", "┤"],
            bottom: border === "rounded" ? ["╰", "┴", "╯"] : ["└", "┴", "┘"],
            up: "┴",
          };
  // Protected automatic columns need content-aware minima before responsive selection.
  // Cache their normalized values so selected accessors still run only once per row.
  const protectedValues = new Map<string, string[]>();
  const sizedColumns = options.columns.map(column => {
    if (column.width !== undefined || column.shrink !== false) return column;
    const values = options.rows.map(row => normalizeCellText(column.value(row)));
    protectedValues.set(column.id, values);
    let natural = column.minWidth ?? 1;
    const measureValue = (value: string) => {
      for (const line of value.split("\n")) natural = Math.max(natural, visibleWidth(line));
    };
    if (options.showHeader !== false) measureValue(normalizeCellText(column.header));
    for (const value of values) measureValue(value);
    return { ...column, minWidth: Math.min(column.maxWidth ?? MAX_WIDTH, natural) };
  });
  const selection = selectColumns(sizedColumns, width, padding, !!glyphs);
  const columns = selection.columns;
  hiddenColumns = selection.hiddenColumns;
  const borderOverhead = glyphs ? columns.length + 1 : 0;
  const required = requiredWidth(columns, padding, !!glyphs);
  if (required > width) {
    return unavailable("too-narrow", [ellipsize(`Needs width ${required}`, width)]);
  }

  const natural = columns.map(() => 1);
  const measure = (values: readonly string[]): string[][] =>
    values.map((value, i) => {
      const lines = value.split("\n");
      for (const line of lines) natural[i] = Math.max(natural[i]!, visibleWidth(line));
      return lines;
    });
  const header =
    options.showHeader !== false
      ? measure(columns.map(c => normalizeCellText(c.header)))
      : undefined;
  const rows: string[][][] = [];
  for (const [rowIndex, row] of options.rows.entries())
    rows.push(
      measure(
        columns.map(c => protectedValues.get(c.id)?.[rowIndex] ?? normalizeCellText(c.value(row))),
      ),
    );
  const paddingOverhead = required - requiredWidth(columns, 0) - borderOverhead;
  const contentBudget = width - paddingOverhead - borderOverhead;
  const message =
    options.rows.length === 0 ? normalizeCellText(options.emptyText ?? "No rows") : "";
  const messageLines = message === "" ? [] : message.split("\n");
  const messageWidth = messageLines.reduce(
    (maximum, line) => Math.max(maximum, visibleWidth(line)),
    0,
  );
  const spanOverhead = paddingOverhead + (glyphs ? columns.length - 1 : 0);
  const widths = allocateWidths(
    columns,
    natural,
    contentBudget,
    options.expand ?? false,
    Math.max(0, messageWidth + (glyphs ? padding : 0) - spanOverhead),
  );
  const interiorWidth = widths.reduce((sum, value) => sum + value, 0) + spanOverhead;
  if (!header && rows.length === 0 && message === "") return unavailable("ready", []);

  const wrap = (row: readonly string[][]) =>
    row.map((lines, i) =>
      lines.flatMap(line =>
        columns[i]!.overflow === "ellipsis"
          ? [ellipsize(line, widths[i]!)]
          : wrapLine(line, widths[i]!),
      ),
    );
  const wrappedHeader = header ? wrap(header) : undefined;
  const wrappedRows = rows.map(wrap);
  const rowHeight = (row: readonly string[][]) =>
    row.reduce((maximum, cell) => Math.max(maximum, cell.length), 1);
  const heights = wrappedRows.map(rowHeight);
  const headerHeight = wrappedHeader ? rowHeight(wrappedHeader) : 0;
  const overhead = headerHeight + (glyphs ? 2 + (header && rows.length ? 1 : 0) : 0);
  const separator = options.showRowSeparators ? 1 : 0;

  return (
    options: TableOptions<Row>,
  ): { lines: string[]; window: TableWindowInfo } & TableMeasurement => {
    let start = Math.min(options.window?.offset ?? 0, Math.max(0, rows.length - 1));
    const budget = options.window ? Math.max(0, options.window.maxHeight - overhead) : Infinity;
    const target = options.window?.keepVisible;
    if (target !== undefined && target < rows.length) {
      if (target < start) start = target;
      else {
        let used = heights[target]!;
        let earliest = target;
        while (earliest > start && used + separator + heights[earliest - 1]! <= budget) {
          used += separator + heights[--earliest]!;
        }
        start = earliest;
      }
    }
    let end = start;
    let used = 0;
    while (end < rows.length) {
      const next = heights[end]! + (end > start ? separator : 0);
      if (used + next > budget) break;
      used += next;
      end++;
    }
    const window: TableWindowInfo = { start, end, total: rows.length, status: "ready" };
    if (options.window && overhead > options.window.maxHeight)
      return { lines: [], window, hiddenColumns };

    const styleBorder = (text: string): string =>
      text && options.theme?.border ? options.theme.border(text) : text;
    const vertical = styleBorder(glyphs?.vertical ?? "");
    const gap = " ".repeat(glyphs || widths.length > 1 ? padding : 0);
    const edge = glyphs ? gap : "";
    const output: string[] = [];
    const rule = (kind: "top" | "middle" | "bottom", spanning = false, toSpan = false): void => {
      if (!glyphs) {
        output.push(styleBorder("─".repeat(interiorWidth)));
        return;
      }
      const [left, join, right] = glyphs[kind];
      const segments = spanning ? [interiorWidth] : widths.map(w => w + 2 * padding);
      output.push(
        styleBorder(
          left +
            segments.map(w => glyphs.horizontal.repeat(w)).join(toSpan ? glyphs.up : join) +
            right,
        ),
      );
    };
    if (glyphs) rule("top", !header && rows.length === 0);
    const appendRow = (
      row: readonly string[][],
      styleCell: (segment: string, columnId: string) => string | undefined,
    ): void => {
      const cells = row;
      const height = rowHeight(cells);
      for (let lineIndex = 0; lineIndex < height; lineIndex++) {
        output.push(
          vertical +
            cells
              .map((cell, columnIndex) => {
                const contentWidth = widths[columnIndex]!;
                const text = sliceByColumn(cell[lineIndex] ?? "", 0, contentWidth, true);
                const extra = contentWidth - visibleWidth(text);
                const align = columns[columnIndex]!.align;
                const left =
                  align === "right" ? extra : align === "center" ? Math.floor(extra / 2) : 0;
                const aligned = " ".repeat(left) + text + " ".repeat(extra - left);
                const segment = edge + aligned + edge;
                const columnId = columns[columnIndex]!.id;
                const styled = styleCell(segment, columnId);
                return styled ?? segment;
              })
              .join(glyphs ? vertical : gap) +
            vertical,
        );
      }
    };

    if (header) {
      appendRow(wrappedHeader!, (segment, columnId) => options.theme?.header?.(segment, columnId));
      if (rows.length > 0 && glyphs) rule("middle");
    }
    for (let rowIndex = start; rowIndex < end; rowIndex++) {
      const cells = wrappedRows[rowIndex]!;
      if (rowIndex > start && options.showRowSeparators) rule("middle");
      const row = options.rows[rowIndex]!;
      appendRow(cells, (segment, columnId) =>
        options.theme?.cell?.(segment, {
          row,
          rowIndex,
          columnId,
        }),
      );
    }
    if (message !== "") {
      if (header && glyphs) rule("middle", false, true);
      for (const line of messageLines) {
        const text = edge + ellipsize(line, interiorWidth - edge.length);
        const segment = glyphs ? text + " ".repeat(interiorWidth - visibleWidth(text)) : text;
        const styled = options.theme?.emptyText?.(segment);
        output.push(vertical + (styled ?? segment) + vertical);
      }
    }
    if (glyphs) rule("bottom", message !== "" || (!header && rows.length === 0));
    // Grapheme boundaries can change when cells meet padding or neighboring cells.
    // Measuring fragments alone is therefore not enough to guarantee the component width bound.
    const lines = output.map(line => {
      if (visibleWidth(line) <= width) return line;
      // Clipping can discard styling callbacks' closing codes. Keep this exceptional
      // line literal rather than leaking attributes or resetting a parent background.
      return sliceByColumn(normalizeCellText(line), 0, width, true);
    });
    return {
      lines: options.window && lines.length > options.window.maxHeight ? [] : lines,
      window,
      hiddenColumns,
    };
  };
}
