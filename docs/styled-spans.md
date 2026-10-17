# Decision: semantic spans within cells

Status: implemented and available in the public API.
Decision issue: `pi-table#2cf3`.
Implementation: `pi-table#9a39` (Red; blocks downstream `pi-kata#vz20`).

## Decision and motivation

Allow a cell accessor to return a readonly sequence of literal-text spans with
optional semantic style tokens. Resolve tokens through a live theme callback
only after layout. Keep scalar cells and their whole-cell styling contract.

This handles `working ·` / `next ·` prefixes, inline badges, and search matches
without searching padded or truncated output. A picker can partition its title
into ordinary and `match` spans when its query changes. Filtering and matching
remain screen-owned; pi-table never matches automatically. The opt-in pure
`matchSpans` helper below handles literal substring highlighting.

### Public shape

```ts
export interface CellSpan {
  text: string;
  style?: string;
}

export type CellValue = string | number | boolean | null | undefined | readonly CellSpan[];

// Addition to TableTheme<Row>:
// span?: (
//   text: string,
//   style: string | undefined,
//   context: CellContext<Row>,
// ) => string;
```

`style` is an opaque, consumer-defined token, not an SGR sequence or a Pi theme
color name. No built-in token vocabulary, token registry, nested spans, overlapping
ranges, callbacks in cell values, or generic parameter for a token union.
Empty arrays display as empty cells; empty spans add no text. Unstyled spans may
omit `style`. Plain strings never acquire spans automatically.

Example usage (see also the runnable [styled-spans extension](../examples/styled-spans.ts)):

```ts
const titleColumn = {
  id: "title",
  header: "Title",
  value: (row: Issue) => [
    { text: row.working ? "working · " : "", style: "working" },
    { text: row.title },
  ],
  compare: (a: Issue, b: Issue) => a.title.localeCompare(b.title),
};

const theme: TableTheme<Issue> = {
  span: (text, token, { selected, focused }) => {
    const current = currentTheme();
    if (selected && focused) return current.fg("accent", text);
    if (token === "working") return current.fg("success", text);
    if (token === "match") return current.style(text, { bold: true });
    return current.fg("text", text);
  },
};
```

### Literal match helper

```ts
import { matchSpans, type MatchSpansOptions } from "@local/pi-table";

const options: MatchSpansOptions = { style: "match", caseSensitive: false };
const spans = matchSpans("Build build", "BUILD", options);
// Feed spans to a column accessor; resolve "match" in theme.span above.
```

`matchSpans(text, query, options?): CellSpan[]` is pure and returns source text
partitioned into unstyled and styled runs. It highlights every occurrence,
including overlapping matches, expands partial-grapheme matches to whole
graphemes, and merges touching highlighted runs. For example, `banana` with
`ana` yields plain `b` and matched `anana`; matching `👩` within `👩‍💻`
highlights the entire emoji. Concatenated span texts equal the input exactly.
Empty text, empty queries, and unmatched queries return a single plain span.

The default token is `"match"`; `style` overrides it. Case is ignored by default;
`caseSensitive: true` uses exact literal matching. Case-insensitive matching
lowercases **each grapheme** using JavaScript's locale-independent `toLowerCase`.
Transformed offsets are mapped by grapheme, not reused as source offsets, so
length-changing lowercasing such as `İ` → `i\u0307` is safe (a query `i` highlights
the whole `İ`). This is not full Unicode case folding: `ß` ≠ `ss`, locale-specific
casing is not applied, and contextual casing across graphemes, such as Greek
final sigma, is not applied. Canonically equivalent encodings are not normalized.

Matching uses literal source text, not normalized display text: tabs, newlines,
spaces and terminal controls are not rewritten or stripped by this helper. The
renderer performs its normal sanitization/layout after spans are returned.
Screens own filtering and can use a different matching policy or build spans
themselves. Recompute spans and invalidate/request redraw after query edits;
the [example](../examples/styled-spans.ts) keeps semantic prefixes outside the
text passed to the helper.

## Contracts and constraints

### Plain text owns layout

A rich cell's plain text is its concatenated span text after the same terminal
control stripping, CR/CRLF normalization and four-space tab expansion as scalar
cells. Span boundaries must not change plain output or width. Normalize the
concatenation with source ownership retained: even a terminal sequence or CRLF
split across spans must behave as in a scalar string. Never measure pre-colored
text or call styling callbacks during measurement.

Measure, size (`shrink: false` included), wrap, align and truncate this one plain
stream, retaining span ownership for surviving content. Do not lay out each span
independently. A span can split over multiple physical lines; whitespace removed
by wrapping has no styled output. Explicit newlines retain current Table behavior.

Graphemes are indivisible even across span boundaries. A grapheme crossing tokens
uses the token of its first surviving code point. A tab's generated spaces use
the tab's token. Keep the existing `?` replacement when a glyph cannot fit the
wrap width; it retains that glyph's token. Do not split surrogate pairs, combining
sequences or emoji to satisfy a token boundary.

Ellipsis retains tokens only on surviving source content; the generated `...`
(or its narrow-width truncation) has no token. Cutting a span mid-way never colors
the ellipsis as though it were source text. Alignment spaces, bordered padding,
and multiline filler also have no token. Headers and empty messages remain scalar.

### Styling and precedence

For scalar cells, `theme.cell` still receives one whole aligned/padded segment per
physical line, exactly as today. For span-valued cells:

- If `theme.span` is absent, render the plain stream through `theme.cell` as today.
- If `theme.span` is present, it owns the complete cell presentation. Call it on
  nonempty output runs, including unstyled content and generated spaces/ellipsis
  with `style === undefined`. Do **not** call `theme.cell` for that cell.
- An unknown token is not an error; the callback chooses its fallback. With no
  styling callbacks, the result is the same literal cell as its scalar equivalent.

This deliberate either/or rule avoids nesting arbitrary SGR callbacks, reset
leaks, or guessing whether a whole-cell selection color should override a token.
It costs consumers a small shared styling helper when supporting both value
forms. The renderer may coalesce adjacent runs of equal token; callback count and
input-span identity are not API guarantees. There is no span index in context.

Like existing theme callbacks, `span` is trusted, pure, synchronous terminal SGR
styling: preserve supplied visible text and width, close owned attributes, do not
emit OSC/cursor controls, and avoid full resets that erase an inherited background.
Data is untrusted and stripped **before** styling; callback output is not a way
to pass untrusted terminal commands through the library.

`CellContext` retains row, rowIndex and columnId; SelectTable also supplies selected
and focused, with the same meaning as its cell callback. The application decides
selection-versus-match precedence in `span`. Keep data uncolored and resolve the
current theme at callback time. Host theme changes still require invalidation;
query-dependent span changes require a setter or invalidation and a host redraw.

### Picker, sorting and caching integration

SelectTable must retain tokens while flattening normalized newlines to spaces,
then ellipsize as today. Its current `singleLine(value)` string conversion cannot
be used unchanged for arrays. Forward selection/focus context to both styling
paths. Never cache styled fragments as layout data; theme changes must not require
reconstructing span values. Existing setters and invalidation remain sufficient.

`sortRows` remains stable and comparator-only: it sorts underlying rows with
`column.compare(a, b)` and never calls `value`. There is no automatic sorting by
array coercion, styled output, tokens, or plain text. For textual sorting, compare
the row's plain semantic field (as above); consumers whose sort key is assembled
from spans must use the same normalized concatenated plain text, not token names.
No new sorting helper or default comparator is part of this decision.

## Alternatives considered

- **Style callbacks in each span:** flexible but put theme behavior into data and
  encourage captured stale themes or pre-colored values. Semantic tokens keep a
  single presentation boundary and are straightforward to recompute for matches.
- **Post-layout `highlight(text, context) => ranges`:** simpler for visible match
  highlighting but offsets would refer to padded, wrapped or ellipsized fragments.
  It loses original positions and confuses repeated prefixes with title content.
  It cannot express arbitrary inline labels without reconstructing source mapping.
  Do not add a second overlapping styling API for this narrower case.
- **Whole-cell styling plus a prefix column only:** still useful for independent
  sortable/hideable metadata, but changes responsive column behavior and cannot
  highlight matches inside a title. It does not meet the demonstrated inline need.

## Implementation boundary and verification

The linked implementation provides public types/exports, source-aware normalization,
render/layout mapping, SelectTable flattening/context, docs and examples.

The Red acceptance tests must cover scalar-equivalent plain text/width for rich
cells, split spans under wrap and ellipsis, unstyled generated content, alignment
and filler, cross-span Unicode and terminal controls, picker single-line behavior,
selection precedence and live-theme invalidation. Protect the existing comparator
contract (display accessors are not invoked by sorting). Include compile-time
coverage for readonly span arrays. Run `npm run check` before closing runtime work.

Decision verification: checked against `src/types.ts`, `src/cell-text.ts`,
`src/render.ts`, `src/layout.ts`, `src/sort.ts`, SelectTable's `flattenColumns` and
`tableOptions`, and the README live-theme recipe. The downstream example was
confirmed in `../pi-kata/src/issue-table.ts`; it currently searches the padded title
with `indexOf(tags)`. The implementation uses source-to-layout mapping rather than wrapping ANSI-styled
strings. The preceding decision verification records the original design review,
not a claim that downstream consumers have migrated.
