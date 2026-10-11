/** Extension-owned hidden-column notice; callers reserve space and truncate to component width. */
export function hiddenColumnNotice(labels: readonly string[]): string | undefined {
  return labels.length ? `Hidden: ${labels.join(" · ")} · widen to show` : undefined;
}
