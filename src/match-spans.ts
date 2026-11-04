import type { CellSpan } from "./types.js";

export interface MatchSpansOptions {
  /** Semantic token for matched text; defaults to "match". */
  token?: string;
  /** Match exact case instead of lowercasing each grapheme; defaults to false. */
  caseSensitive?: boolean;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Highlight every literal occurrence, including overlaps, without splitting
 * graphemes. Concatenating the spans always reproduces text exactly.
 * Case-insensitive matching lowercases each grapheme (not full Unicode case
 * folding). No whitespace or Unicode normalization is performed.
 * Empty or unmatched queries return one plain span.
 */
export function matchSpans(
  text: string,
  query: string,
  options: MatchSpansOptions = {},
): CellSpan[] {
  if (!text || !query) return [{ text }];
  const fold = (segment: string) => (options.caseSensitive ? segment : segment.toLowerCase());
  let offset = 0;
  const segments = Array.from(graphemes.segment(text), ({ segment }) => {
    const folded = fold(segment);
    const start = offset;
    offset += folded.length;
    return { text: segment, folded, start, end: offset };
  });
  const haystack = segments.map(segment => segment.folded).join("");
  const needle = Array.from(graphemes.segment(query), ({ segment }) => fold(segment)).join("");
  const ranges: { start: number; end: number }[] = [];
  for (let from = 0; from < haystack.length;) {
    const start = haystack.indexOf(needle, from);
    if (start < 0) break;
    const end = start + needle.length;
    const previous = ranges.at(-1);
    if (previous && start <= previous.end) previous.end = end;
    else ranges.push({ start, end });
    from = start + 1; // Include overlapping occurrences.
  }
  if (ranges.length === 0) return [{ text }];

  const spans: CellSpan[] = [];
  let rangeIndex = 0;
  for (const segment of segments) {
    while (ranges[rangeIndex] && ranges[rangeIndex]!.end <= segment.start) rangeIndex++;
    const range = ranges[rangeIndex];
    // Intersection expands even a partial match to its whole source grapheme.
    // Folded offsets never become source offsets, including after İ -> i + dot.
    const token = range && range.start < segment.end ? (options.token ?? "match") : undefined;
    const previous = spans.at(-1);
    if (previous && previous.token === token) previous.text += segment.text;
    else spans.push({ text: segment.text, ...(token === undefined ? {} : { token }) });
  }
  return spans;
}
