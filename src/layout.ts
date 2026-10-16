import type { TableColumn, TableOptions } from "./types.js";

function positive(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer.`);
  }
}

export function validateOptions<Row>(options: TableOptions<Row>): void {
  if (options.window) {
    const fields = {
      offset: options.window.offset,
      maxHeight: options.window.maxHeight,
      ...(options.window.keepVisible === undefined
        ? {}
        : { keepVisible: options.window.keepVisible }),
    };
    for (const [name, value] of Object.entries(fields)) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError(`Table window ${name} must be a nonnegative safe integer.`);
      }
    }
  }
  const padding = options.padding ?? 1;
  if (!Number.isSafeInteger(padding) || padding < 0) {
    throw new RangeError("Table padding must be a nonnegative safe integer.");
  }
  const ids = new Set<string>();
  for (const column of options.columns) {
    if (ids.has(column.id)) throw new RangeError(`Column "${column.id}" id must be unique.`);
    ids.add(column.id);
    const context = `Column "${column.id}"`;
    if (!Number.isFinite(column.priority ?? 0)) {
      throw new RangeError(`${context} priority must be finite.`);
    }
    if (column.width !== undefined) {
      positive(column.width, `${context} width`);
      if (
        column.minWidth !== undefined ||
        column.maxWidth !== undefined ||
        column.grow !== undefined
      ) {
        throw new RangeError(`${context} fixed width excludes minWidth, maxWidth and grow.`);
      }
    } else {
      positive(column.minWidth ?? 1, `${context} minWidth`);
      if (column.maxWidth !== undefined) positive(column.maxWidth, `${context} maxWidth`);
      if ((column.minWidth ?? 1) > (column.maxWidth ?? Number.MAX_SAFE_INTEGER)) {
        throw new RangeError(`${context} minWidth must not exceed maxWidth.`);
      }
      if (!Number.isFinite(column.grow ?? 1) || (column.grow ?? 1) < 0) {
        throw new RangeError(`${context} grow must be finite and nonnegative.`);
      }
    }
  }
}

/** BigInt totals keep impossible configurations exact, including horizontal overhead. */
export function requiredWidth<Row>(
  columns: readonly TableColumn<Row>[],
  padding: number,
  bordered = false,
): bigint {
  const count = BigInt(columns.length);
  const overhead = bordered
    ? count * 2n * BigInt(padding) + count + 1n
    : BigInt(Math.max(0, columns.length - 1)) * BigInt(padding);
  return columns.reduce((sum, c) => sum + BigInt(c.width ?? c.minWidth ?? 1), overhead);
}

/** Preserve display order while dropping the least important columns, rightmost on ties. */
export function selectColumns<Row>(
  columns: readonly TableColumn<Row>[],
  width: number,
  padding: number,
  bordered: boolean,
): { columns: readonly TableColumn<Row>[]; hiddenColumns: { id: string; header: string }[] } {
  const ranked = columns.map((column, index) => ({ column, index }));
  ranked.sort((a, b) => {
    const left = a.column.priority ?? 0;
    const right = b.column.priority ?? 0;
    return left === right ? b.index - a.index : left < right ? -1 : 1;
  });
  const hidden = new Set<string>();
  let selected = columns;
  for (const { column } of ranked) {
    if (selected.length <= 1 || requiredWidth(selected, padding, bordered) <= BigInt(width)) break;
    hidden.add(column.id);
    selected = selected.filter(c => c.id !== column.id);
  }
  return {
    columns: selected,
    hiddenColumns: columns.filter(c => hidden.has(c.id)).map(({ id, header }) => ({ id, header })),
  };
}

// Exact binary weights avoid overflow and underflow for extreme finite grow values.
function weight(value: number): bigint {
  if (value === 0) return 0n;
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  const fraction = bits & ((1n << 52n) - 1n);
  return exponent === 0 ? fraction : ((1n << 52n) | fraction) << BigInt(exponent - 1);
}

/** Capped proportional allocation; largest remainders tie in column order. */
function distribute(widths: number[], caps: number[], weights: bigint[], budget: number): void {
  while (budget > 0) {
    const eligible = widths.map((_, i) => i).filter(i => widths[i]! < caps[i]! && weights[i]! > 0n);
    if (eligible.length === 0) return;
    const total = eligible.reduce((sum, i) => sum + weights[i]!, 0n);
    const shares = eligible.map(i => {
      const product = BigInt(budget) * weights[i]!;
      return { i, amount: Number(product / total), remainder: product % total };
    });
    let leftovers = budget - shares.reduce((sum, s) => sum + s.amount, 0);
    shares.sort((a, b) =>
      a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1,
    );
    for (const share of shares) {
      if (leftovers > 0) {
        share.amount++;
        leftovers--;
      }
      const added = Math.min(share.amount, caps[share.i]! - widths[share.i]!);
      widths[share.i]! += added;
      budget -= added;
    }
  }
}

/** Caller supplies measured natural widths and a feasible budget after all overhead. */
export function allocateWidths<Row>(
  columns: readonly TableColumn<Row>[],
  natural: number[],
  budget: number,
  expand: boolean,
  spanningContentWidth = 0,
): number[] {
  const widths = columns.map(c => c.width ?? c.minWidth ?? 1);
  const caps = columns.map(c => c.width ?? c.maxWidth ?? Number.MAX_SAFE_INTEGER);
  const targets = columns.map((_, i) => Math.max(widths[i]!, Math.min(caps[i]!, natural[i]!)));
  const remaining = () => budget - widths.reduce((sum, w) => sum + w, 0);
  distribute(
    widths,
    targets,
    targets.map((target, i) => BigInt(target - widths[i]!)),
    remaining(),
  );
  // Spanning content has no column affinity. Grow weights apply only to expansion.
  const spanDeficit = spanningContentWidth - widths.reduce((sum, w) => sum + w, 0);
  distribute(
    widths,
    caps,
    columns.map(c => (c.width === undefined ? 1n : 0n)),
    Math.min(remaining(), Math.max(0, spanDeficit)),
  );
  if (expand)
    distribute(
      widths,
      caps,
      columns.map(c => (c.width === undefined ? weight(c.grow ?? 1) : 0n)),
      remaining(),
    );
  return widths;
}
