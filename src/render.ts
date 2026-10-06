import type { TableOptions } from "./types.js";

/** Stage 1 implementation entry point. Keep this renderer internal. */
export function renderTable<Row>(
  _options: TableOptions<Row>,
  _width: number,
): string[] {
  throw new Error("Table rendering is not implemented yet. See PLAN.md Stage 1.");
}
