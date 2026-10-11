/** Consumer-owned disclosure; callers reserve space and truncate to their host width. */
export function hiddenColumnNotice(labels: readonly string[]): string | undefined {
  return labels.length ? `Hidden: ${labels.join(" · ")} · widen to show` : undefined;
}
