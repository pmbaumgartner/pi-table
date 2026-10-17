import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { Input, matchesKey } from "@earendil-works/pi-tui";
import { Table, type CellSpan, type TableTheme } from "@local/pi-table";

type Issue = { title: string; working: boolean };

// Match only source title text, never the semantic prefix or padded output.
function titleSpans(row: Issue, query: string): readonly CellSpan[] {
  const spans: CellSpan[] = [
    { text: row.working ? "working · " : "next · ", style: row.working ? "working" : "next" },
  ];
  let offset = 0;
  while (query) {
    const index = row.title.indexOf(query, offset);
    if (index < 0) break;
    spans.push(
      { text: row.title.slice(offset, index) },
      { text: row.title.slice(index, index + query.length), style: "match" },
    );
    offset = index + query.length;
  }
  spans.push({ text: row.title.slice(offset) });
  return spans;
}

function issueTheme(current: () => Theme): TableTheme<Issue> {
  return {
    header: text => current().style(text, { bold: true }),
    span: (text, token) => {
      const theme = current();
      if (token === "working") return theme.fg("success", text);
      if (token === "next") return theme.fg("muted", text);
      if (token === "match") return theme.style(theme.fg("accent", text), { bold: true });
      return text; // Includes generated padding/ellipsis and unknown tokens.
    },
  };
}

/** Build first: npm run build. Load: pi --extension ./examples/styled-spans.ts */
export default function styledSpansExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-spans", {
    description: "Semantic prefixes and literal, case-sensitive search highlighting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;
      await ctx.ui.custom<void>((tui, _theme, _keys, done) => {
        const input = new Input({ prompt: "Highlight: ", placeholder: "type a title fragment" });
        input.focused = true;
        let query = "";
        const table = new Table<Issue>({
          columns: [
            {
              id: "title",
              header: "Issue",
              value: row => titleSpans(row, query),
              compare: (a, b) => a.title.localeCompare(b.title),
            },
          ],
          rows: [
            { title: "Build semantic spans", working: true },
            { title: "Search titles without precolored data", working: false },
          ],
          theme: issueTheme(() => ctx.ui.theme),
        });
        return {
          render: width => [
            ...input.render(width),
            ...table.render(width),
            "Esc: close · matches are case-sensitive",
          ],
          handleInput: data => {
            if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) {
              done();
              return;
            }
            input.handleInput(data);
            query = input.getValue();
            // The accessor closes over query: invalidate cached layout after it changes.
            table.invalidate();
            tui.requestRender();
          },
          invalidate: () => {
            input.invalidate();
            // Host theme changes invalidate styling; callbacks read the live theme.
            table.invalidate();
          },
        };
      });
    },
  });
}
