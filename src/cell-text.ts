import { stripTerminalSequences } from "@earendil-works/pi-tui";
import type { CellValue } from "./types.js";

/**
 * Convert unstyled data to literal display text before measuring or styling it.
 * Tabs become four spaces; newlines are retained for the eventual cell renderer.
 */
export function normalizeCellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  return stripTerminalSequences(String(value))
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "");
}
