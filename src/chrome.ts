/** Internal vertical chrome facts; row heights, separators, and empty text are body lines. */
export function tableChrome({
  headerHeight,
  bordered,
  hasData,
  hasEmptyMessage,
}: {
  headerHeight: number;
  bordered: boolean;
  hasData: boolean;
  hasEmptyMessage: boolean;
}) {
  const headerSeparator = bordered && headerHeight > 0 && (hasData || hasEmptyMessage);
  const firstDataLine = (bordered ? 1 : 0) + headerHeight + (headerSeparator ? 1 : 0);
  return {
    headerSeparator,
    firstDataLine,
    chromeHeight: firstDataLine + (bordered ? 1 : 0),
  };
}
