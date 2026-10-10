import { sliceByColumn, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { allocateWidths, requiredWidth, validateOptions } from "./layout.js";
import { normalizeCellText } from "./cell-text.js";
import type { TableMeasurement, TableOptions } from "./types.js";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Pi's wrapper can emit an over-width line for a glyph wider than the column.
// Replace only such indivisible glyphs with "?", retaining all later text.
function wrapLine(text: string, width: number): string[] {
  const representable = Array.from(graphemes.segment(text), ({ segment }) =>
    visibleWidth(segment) > width ? "?" : segment).join("");
  return wrapTextWithAnsi(representable, width);
}

function ellipsize(text: string, width: number): string {
  // Pi truncation adds SGR resets even to plain input; measurement stays literal.
  return normalizeCellText(truncateToWidth(text, width, "…"));
}

/** Layout literal data first, then decorate physical cell segments. */
export function renderTable<Row>(
  options: TableOptions<Row>,
  width: number,
): { lines: string[]; measurement: TableMeasurement } {
  const measurement: TableMeasurement = { height: 0, headerHeight: 0, frameHeight: 0, rows: [], status: "ready" };
  const result = (lines: string[]) => {
    measurement.height = lines.length;
    measurement.frameHeight = lines.length - measurement.headerHeight
      - measurement.rows.reduce((sum, row) => sum + row.end - row.start, 0);
    return { lines, measurement };
  };
  if (!Number.isSafeInteger(width) || width < 0) {
    throw new RangeError("Table render width must be a nonnegative safe integer.");
  }
  validateOptions(options);
  if (width === 0 || options.columns.length === 0) {
    measurement.status = "hidden";
    return result([]);
  }
  const gutterWidth = options.selection === undefined ? 0 : 2;
  const padding = options.padding ?? 1;
  const border = options.border ?? "none";
  const glyphs = border === "none" ? undefined : border === "ascii"
    ? { horizontal: "-", vertical: "|", top: ["+", "+", "+"], middle: ["+", "+", "+"], bottom: ["+", "+", "+"], up: "+" }
    : { horizontal: "─", vertical: "│", top: border === "rounded" ? ["╭", "┬", "╮"] : ["┌", "┬", "┐"], middle: ["├", "┼", "┤"], bottom: border === "rounded" ? ["╰", "┴", "╯"] : ["└", "┴", "┘"], up: "┴" };
  const decoration = glyphs ? options.columns.length + 1 : 0;
  const required = requiredWidth(options.columns, padding, decoration + gutterWidth);
  if (required > BigInt(width)) {
    measurement.status = "too-narrow";
    return result([ellipsize(`Needs width ${required}`, width)]);
  }

  const natural = options.columns.map(() => 1);
  const measure = (values: readonly string[]): string[][] => values.map((value, i) => {
    const lines = value.split("\n");
    for (const line of lines) natural[i] = Math.max(natural[i]!, visibleWidth(line));
    return lines;
  });
  const rows: string[][][] = [];
  if (options.showHeader !== false) rows.push(measure(options.columns.map(c => normalizeCellText(c.header))));
  for (const row of options.rows) rows.push(measure(options.columns.map(c => normalizeCellText(c.value(row)))));
  const paddingOverhead = Number(requiredWidth(options.columns, padding) - requiredWidth(options.columns, 0));
  const contentBudget = width - gutterWidth - paddingOverhead - decoration;
  const message = options.rows.length === 0 ? normalizeCellText(options.emptyText ?? "No rows") : "";
  const messageLines = message === "" ? [] : message.split("\n");
  const messageWidth = messageLines.reduce((maximum, line) => Math.max(maximum, visibleWidth(line)), 0);
  const spanOverhead = paddingOverhead + (glyphs ? options.columns.length - 1 : 0);
  const widths = allocateWidths(options.columns, natural, contentBudget, options.expand ?? false,
    Math.max(0, messageWidth + padding - spanOverhead));
  const interiorWidth = widths.reduce((sum, value) => sum + value + 2 * padding, 0)
    + (glyphs ? widths.length - 1 : 0);
  if (rows.length === 0 && message === "") return result([]);

  const styleBorder = (text: string): string => text && options.theme?.border
    ? options.theme.border(text) : text;
  const vertical = styleBorder(glyphs?.vertical ?? "");
  const edge = " ".repeat(padding);
  const output: string[] = [];
  const markers = new Map<number, string>();
  const rule = (kind: "top" | "middle" | "bottom", spanning = false, toSpan = false): void => {
    if (!glyphs) { output.push(styleBorder("─".repeat(interiorWidth))); return; }
    const [left, join, right] = glyphs[kind];
    const segments = spanning ? [interiorWidth] : widths.map(w => w + 2 * padding);
    output.push(styleBorder(left + segments.map(w => glyphs.horizontal.repeat(w)).join(toSpan ? glyphs.up : join) + right));
  };
  if (glyphs) rule("top", rows.length === 0);
  const appendRow = (cells: readonly string[][], index: number): void => {
    const rowIndex = index - (options.showHeader !== false ? 1 : 0);
    const selected = rowIndex >= 0 && options.selection?.rowIndex === rowIndex;
    const selectionFocused = selected && options.selection!.focused;
    if (selected) {
      const marker = border === "ascii" ? (selectionFocused ? "> " : "* ")
        : (selectionFocused ? "→ " : "• ");
      markers.set(output.length, options.theme?.selectionMarker?.(marker, {
        row: options.rows[rowIndex]!, rowIndex, focused: selectionFocused,
      }) ?? marker);
    }
    const height = cells.reduce((maximum, cell) => Math.max(maximum, cell.length), 1);
    for (let lineIndex = 0; lineIndex < height; lineIndex++) {
      output.push(vertical + cells.map((cell, columnIndex) => {
        const contentWidth = widths[columnIndex]!;
        const text = sliceByColumn(cell[lineIndex] ?? "", 0, contentWidth, true);
        const extra = contentWidth - visibleWidth(text);
        const align = options.columns[columnIndex]!.align;
        const left = align === "right" ? extra : align === "center" ? Math.floor(extra / 2) : 0;
        const aligned = " ".repeat(left) + text + " ".repeat(extra - left);
        const segment = edge + aligned + edge;
        const columnId = options.columns[columnIndex]!.id;
        const styled = rowIndex < 0
          ? options.theme?.header?.(segment, columnId)
          : options.theme?.cell?.(segment, { row: options.rows[rowIndex]!, rowIndex, columnId, selected, selectionFocused });
        return styled ?? segment;
      }).join(vertical) + vertical);
    }
  };

  for (const [index, row] of rows.entries()) {
    if (index > 0 && ((options.showHeader !== false && index === 1 && glyphs) ||
        (options.showRowSeparators && (options.showHeader === false || index > 1)))) rule("middle");
    const start = output.length;
    appendRow(row.map((lines, i) => lines.flatMap(line =>
      options.columns[i]!.overflow === "ellipsis"
        ? [ellipsize(line, widths[i]!)]
        : wrapLine(line, widths[i]!))), index);
    if (options.showHeader !== false && index === 0) measurement.headerHeight = output.length - start;
    else measurement.rows.push({ start, end: output.length });
  }
  if (message !== "") {
    if (rows.length > 0 && glyphs) rule("middle", false, true);
    for (const line of messageLines) {
      const text = edge + ellipsize(line, interiorWidth - padding);
      const segment = glyphs ? text + " ".repeat(interiorWidth - visibleWidth(text)) : text;
      const styled = options.theme?.emptyText?.(segment);
      output.push(vertical + (styled ?? segment) + vertical);
    }
  }
  if (glyphs) rule("bottom", message !== "" || rows.length === 0);
  // Grapheme boundaries can change when cells meet padding or neighboring cells.
  // Measuring fragments alone is therefore not enough to guarantee the host bound.
  return result(output.map((content, index) => {
    const line = (gutterWidth ? markers.get(index) ?? "  " : "") + content;
    if (visibleWidth(line) <= width) return line;
    // Clipping can discard decorators' closing codes. Keep this exceptional
    // line literal rather than leaking attributes or resetting a parent background.
    return sliceByColumn(normalizeCellText(line), 0, width, true);
  }));
}
