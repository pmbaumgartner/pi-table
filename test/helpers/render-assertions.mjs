import assert from "node:assert/strict";
import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export function assertLinesWithinWidth(lines, width, context = "") {
  for (const [index, line] of lines.entries()) {
    const actual = visibleWidth(line);
    assert.ok(
      actual <= width,
      `${context ? `${context}: ` : ""}line ${index}: visible width ${actual} exceeds limit ${width}: ${JSON.stringify(line)}`,
    );
  }
}

export function assertHiddenNotice(lines, width, expectedNotice) {
  const plain = lines.map(stripTerminalSequences);
  assert.deepEqual(
    plain.filter(line => line.startsWith("Hidden:") || line === "Hi..." || line === "Hid..."),
    expectedNotice ? [stripTerminalSequences(truncateToWidth(expectedNotice, width))] : [],
  );
}
