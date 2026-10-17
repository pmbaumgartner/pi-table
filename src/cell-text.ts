import {
  stripTerminalSequences,
  visibleWidth,
  wrapTextWithAnsi,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import type { CellSpan, CellValue } from "./types.js";

/** Plain text and UTF-16 source ownership; never contains styled output. */
export interface CellText {
  text: string;
  tokens: (string | undefined)[];
  rich: boolean;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function isSpans(value: CellValue): value is readonly CellSpan[] {
  return Array.isArray(value);
}

/** Convert untrusted data to literal text before measuring or styling. */
export function normalizeCellText(value: CellValue): string {
  if (isSpans(value)) return normalizeCell(value).text;
  if (value === null || value === undefined) return "";
  return stripTerminalSequences(String(value))
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "");
}

export function sliceCell(cell: CellText, start: number, end = cell.text.length): CellText {
  return {
    text: cell.text.slice(start, end),
    tokens: cell.tokens.slice(start, end),
    rich: cell.rich,
  };
}

export function normalizeCell(value: CellValue): CellText {
  if (!isSpans(value)) {
    const text = normalizeCellText(value);
    return { text, tokens: Array<string | undefined>(text.length).fill(undefined), rich: false };
  }
  const raw = value.map(span => span.text).join("");
  const owners = value.flatMap(span =>
    Array<string | undefined>(span.text.length).fill(span.style),
  );
  // Match the sequences recognized by Pi's stripTerminalSequences. Work on the
  // concatenation, not individual spans, so control sequences can cross tokens.
  const controls = /\x1b\[[^mGKHJ]*[mGKHJ]|\x1b[\]_](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)/g;
  let text = "";
  const tokens: (string | undefined)[] = [];
  let from = 0;
  const copy = (end: number) => {
    text += raw.slice(from, end);
    for (let i = from; i < end; i++) tokens.push(owners[i]);
  };
  for (const match of raw.matchAll(controls)) {
    copy(match.index);
    from = match.index + match[0].length;
  }
  copy(raw.length);
  const clean: CellText = { text: "", tokens: [], rich: true };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const token = tokens[i];
    let output = ch;
    if (ch === "\r") {
      output = "\n";
      if (text[i + 1] === "\n") i++;
    } else if (ch === "\t") output = "    ";
    else if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(ch)) continue;
    clean.text += output;
    for (let j = 0; j < output.length; j++) clean.tokens.push(token);
  }
  return clean;
}

export function splitCell(cell: CellText): CellText[] {
  let start = 0;
  return cell.text.split("\n").map(line => {
    const part = sliceCell(cell, start, start + line.length);
    start += line.length + 1;
    return part;
  });
}

/** Picker normalization keeps ownership while collapsing newline runs and trimming. */
export function singleLineCell(value: CellValue): CellValue {
  const cell = normalizeCell(value);
  if (!cell.rich) return cell.text.replace(/\n+/g, " ").trim();
  const spans: { text: string; style?: string }[] = [];
  const start = cell.text.length - cell.text.trimStart().length;
  const end = cell.text.trimEnd().length;
  for (let i = start; i < end; i++) {
    const ch = cell.text[i]!;
    const style = cell.tokens[i];
    spans.push({ text: ch === "\n" ? " " : ch, ...(style === undefined ? {} : { style }) });
    if (ch === "\n") while (cell.text[i + 1] === "\n") i++;
  }
  return spans;
}

export function layoutCell(cell: CellText, width: number, ellipsis: boolean): CellText[] {
  if (ellipsis) {
    const text = normalizeCellText(truncateToWidth(cell.text, width));
    const kept =
      visibleWidth(cell.text) <= width
        ? text.length
        : Math.max(0, text.length - Math.min(3, width));
    const tokens = Array<string | undefined>(text.length).fill(undefined);
    // Resolve grapheme ownership only after normalization/flattening and cuts:
    // the first surviving code point owns the entire grapheme, never a token boundary.
    for (const { segment, index } of graphemes.segment(text.slice(0, kept))) {
      tokens.fill(cell.tokens[index], index, index + segment.length);
    }
    return [{ text, tokens, rich: cell.rich }];
  }
  let text = "";
  const tokens: (string | undefined)[] = [];
  for (const { segment, index } of graphemes.segment(cell.text)) {
    const output = visibleWidth(segment) > width ? "?" : segment;
    text += output;
    for (let i = 0; i < output.length; i++) tokens.push(cell.tokens[index]);
  }
  const source = { text, tokens, rich: cell.rich };
  let cursor = 0;
  return wrapTextWithAnsi(text, width).map(line => {
    // Pi's plain wrapper only removes whitespace; every emitted line is a
    // contiguous source slice. Advance monotonically to disambiguate repeats.
    const start = text.indexOf(line, cursor);
    cursor = start + line.length;
    return sliceCell(source, start, cursor);
  });
}
