// Interpret observable SGR state without using production rendering helpers.
export function decodeSgr(line) {
  let fg = null,
    bg = null,
    bold = false;
  const cells = [];
  // eslint-disable-next-line no-control-regex -- SGR decoding intentionally matches ESC.
  for (const token of line.match(/\x1b\[[\d;]*m|[^\x1b]/gu) ?? []) {
    if (token.startsWith("\x1b")) {
      for (const code of token.slice(2, -1).split(";").map(Number)) {
        if (code === 0) {
          fg = null;
          bg = null;
          bold = false;
        } else if (code === 1) bold = true;
        else if (code === 22) bold = false;
        else if (code === 39) fg = null;
        else if (code === 49) bg = null;
        else if (code >= 30 && code <= 37) fg = code;
        else if (code >= 40 && code <= 47) bg = code;
      }
    } else cells.push({ text: token, fg, bg, bold });
  }
  return { cells, finalState: { fg, bg, bold } };
}
