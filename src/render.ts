import {
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { allocateWidths, requiredWidth, validateOptions } from "./layout.js";
import { normalizeCellText } from "./cell-text.js";
import type { TableOptions, TableWindowInfo } from "./types.js";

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
  const unavailable =
    (status: TableWindowInfo["status"], lines: string[]) => (presentation: TableOptions<Row>) => ({
      lines: presentation.window && lines.length > presentation.window.maxHeight ? [] : lines,
      window: { start: 0, end: 0, total: options.rows.length, status },
    });
  if (!Number.isSafeInteger(width) || width < 0) {
    throw new RangeError("Table render width must be a nonnegative safe integer.");
  }
  validateOptions(options);
  if (width === 0 || options.columns.length === 0) {
    return unavailable("hidden", []);
  }
  const gutterWidth = options.selection === undefined ? 0 : 2;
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
  const borderOverhead = glyphs ? options.columns.length + 1 : 0;
  const required = requiredWidth(options.columns, padding, borderOverhead + gutterWidth);
  if (required > BigInt(width)) {
    return unavailable("too-narrow", [ellipsize(`Needs width ${required}`, width)]);
  }

  const natural = options.columns.map(() => 1);
  const measure = (values: readonly string[]): string[][] =>
    values.map((value, i) => {
      const lines = value.split("\n");
      for (const line of lines) natural[i] = Math.max(natural[i]!, visibleWidth(line));
      return lines;
    });
  const header =
    options.showHeader !== false
      ? measure(options.columns.map(c => normalizeCellText(c.header)))
      : undefined;
  const rows: string[][][] = [];
  for (const row of options.rows)
    rows.push(measure(options.columns.map(c => normalizeCellText(c.value(row)))));
  const paddingOverhead = Number(
    requiredWidth(options.columns, padding) - requiredWidth(options.columns, 0),
  );
  const contentBudget = width - gutterWidth - paddingOverhead - borderOverhead;
  const message =
    options.rows.length === 0 ? normalizeCellText(options.emptyText ?? "No rows") : "";
  const messageLines = message === "" ? [] : message.split("\n");
  const messageWidth = messageLines.reduce(
    (maximum, line) => Math.max(maximum, visibleWidth(line)),
    0,
  );
  const spanOverhead = paddingOverhead + (glyphs ? options.columns.length - 1 : 0);
  const widths = allocateWidths(
    options.columns,
    natural,
    contentBudget,
    options.expand ?? false,
    Math.max(0, messageWidth + padding - spanOverhead),
  );
  const interiorWidth =
    widths.reduce((sum, value) => sum + value + 2 * padding, 0) + (glyphs ? widths.length - 1 : 0);
  if (!header && rows.length === 0 && message === "") return unavailable("ready", []);

  const wrap = (row: readonly string[][]) =>
    row.map((lines, i) =>
      lines.flatMap(line =>
        options.columns[i]!.overflow === "ellipsis"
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

  return (options: TableOptions<Row>): { lines: string[]; window: TableWindowInfo } => {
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
    if (options.window && overhead > options.window.maxHeight) return { lines: [], window };

    const styleBorder = (text: string): string =>
      text && options.theme?.border ? options.theme.border(text) : text;
    const vertical = styleBorder(glyphs?.vertical ?? "");
    const edge = " ".repeat(padding);
    const output: string[] = [];
    const markers = new Map<number, string>();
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
                const align = options.columns[columnIndex]!.align;
                const left =
                  align === "right" ? extra : align === "center" ? Math.floor(extra / 2) : 0;
                const aligned = " ".repeat(left) + text + " ".repeat(extra - left);
                const segment = edge + aligned + edge;
                const columnId = options.columns[columnIndex]!.id;
                const styled = styleCell(segment, columnId);
                return styled ?? segment;
              })
              .join(vertical) +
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
      const lineStart = output.length;
      const row = options.rows[rowIndex]!;
      const selected = options.selection?.rowIndex === rowIndex;
      const selectionFocused = selected && options.selection!.focused;
      if (selected) {
        const marker =
          border === "ascii" ? (selectionFocused ? "> " : "* ") : selectionFocused ? "→ " : "• ";
        markers.set(
          lineStart,
          options.theme?.selectionMarker?.(marker, {
            row,
            rowIndex,
            focused: selectionFocused,
          }) ?? marker,
        );
      }
      appendRow(cells, (segment, columnId) =>
        options.theme?.cell?.(segment, {
          row,
          rowIndex,
          columnId,
          selected,
          selectionFocused,
        }),
      );
    }
    if (message !== "") {
      if (header && glyphs) rule("middle", false, true);
      for (const line of messageLines) {
        const text = edge + ellipsize(line, interiorWidth - padding);
        const segment = glyphs ? text + " ".repeat(interiorWidth - visibleWidth(text)) : text;
        const styled = options.theme?.emptyText?.(segment);
        output.push(vertical + (styled ?? segment) + vertical);
      }
    }
    if (glyphs) rule("bottom", message !== "" || (!header && rows.length === 0));
    // Grapheme boundaries can change when cells meet padding or neighboring cells.
    // Measuring fragments alone is therefore not enough to guarantee the component width bound.
    const lines = output.map((content, index) => {
      const line = (gutterWidth ? (markers.get(index) ?? "  ") : "") + content;
      if (visibleWidth(line) <= width) return line;
      // Clipping can discard styling callbacks' closing codes. Keep this exceptional
      // line literal rather than leaking attributes or resetting a parent background.
      return sliceByColumn(normalizeCellText(line), 0, width, true);
    });
    return {
      lines: options.window && lines.length > options.window.maxHeight ? [] : lines,
      window,
    };
  };
}
