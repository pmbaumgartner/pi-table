import type { TableColumn, TableMeasurement, TableOptions } from "./types.js";

export const MAX_WIDTH = 10_000;
const MAX_GROW = 1_000;

function positive(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_WIDTH) {
    throw new RangeError(`${name} must be an integer between 1 and ${MAX_WIDTH}.`);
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
  if (!Number.isInteger(padding) || padding < 0 || padding > MAX_WIDTH) {
    throw new RangeError(`Table padding must be an integer between 0 and ${MAX_WIDTH}.`);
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
        column.grow !== undefined ||
        column.shrink !== undefined
      ) {
        throw new RangeError(
          `${context} fixed width excludes minWidth, maxWidth, grow and shrink.`,
        );
      }
    } else {
      positive(column.minWidth ?? 1, `${context} minWidth`);
      if (column.maxWidth !== undefined) positive(column.maxWidth, `${context} maxWidth`);
      if ((column.minWidth ?? 1) > (column.maxWidth ?? MAX_WIDTH)) {
        throw new RangeError(`${context} minWidth must not exceed maxWidth.`);
      }
      const grow = column.grow ?? 1;
      if (!Number.isFinite(grow) || grow < 0 || grow > MAX_GROW) {
        throw new RangeError(`${context} grow must be finite and between 0 and ${MAX_GROW}.`);
      }
    }
  }
}

/** Minimum content widths plus horizontal overhead. */
export function requiredWidth<Row>(
  columns: readonly TableColumn<Row>[],
  padding: number,
  bordered = false,
): number {
  const count = columns.length;
  const overhead = bordered ? count * 2 * padding + count + 1 : Math.max(0, count - 1) * padding;
  return columns.reduce((sum, c) => sum + (c.width ?? c.minWidth ?? 1), overhead);
}

/** Preserve display order while dropping the least important columns, rightmost on ties. */
export function selectColumns<Row>(
  columns: readonly TableColumn<Row>[],
  width: number,
  padding: number,
  bordered: boolean,
): { columns: readonly TableColumn<Row>[] } & TableMeasurement {
  const ranked = columns.map((column, index) => ({ column, index }));
  ranked.sort((a, b) => {
    const left = a.column.priority ?? 0;
    const right = b.column.priority ?? 0;
    return left === right ? b.index - a.index : left < right ? -1 : 1;
  });
  const hidden = new Set<string>();
  let selected = columns;
  for (const { column } of ranked) {
    if (selected.length <= 1 || requiredWidth(selected, padding, bordered) <= width) break;
    hidden.add(column.id);
    selected = selected.filter(c => c.id !== column.id);
  }
  return {
    columns: selected,
    hiddenColumns: columns
      .filter(c => hidden.has(c.id))
      .map(({ id, header, label }) => ({ id, header, label: label ?? header })),
  };
}

/** Capped proportional allocation; largest remainders tie in column order. */
function distribute(widths: number[], caps: number[], weights: number[], budget: number): void {
  while (budget > 0) {
    const eligible = widths.map((_, i) => i).filter(i => widths[i]! < caps[i]! && weights[i]! > 0);
    if (eligible.length === 0) return;
    const total = eligible.reduce((sum, i) => sum + weights[i]!, 0);
    const shares = eligible.map(i => {
      const product = budget * weights[i]!;
      return { i, amount: Math.floor(product / total), remainder: product % total };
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
  fullWidthContent = 0,
): number[] {
  const widths = columns.map(c => c.width ?? c.minWidth ?? 1);
  const caps = columns.map(c => c.width ?? c.maxWidth ?? MAX_WIDTH);
  const targets = columns.map((_, i) => Math.max(widths[i]!, Math.min(caps[i]!, natural[i]!)));
  const remaining = () => budget - widths.reduce((sum, w) => sum + w, 0);
  distribute(
    widths,
    targets,
    targets.map((target, i) => target - widths[i]!),
    remaining(),
  );
  // Full-width content has no column affinity. Grow weights apply only to expansion.
  const fullWidthDeficit = fullWidthContent - widths.reduce((sum, w) => sum + w, 0);
  distribute(
    widths,
    caps,
    columns.map(c => (c.width === undefined ? 1 : 0)),
    Math.min(remaining(), Math.max(0, fullWidthDeficit)),
  );
  if (expand)
    distribute(
      widths,
      caps,
      columns.map(c => (c.width === undefined ? (c.grow ?? 1) : 0)),
      remaining(),
    );
  return widths;
}
