import { rawKeyHint, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import { Input, truncateToWidth } from "@earendil-works/pi-tui";
import { Table, matchSpans, type CellSpan, type TableTheme } from "@pmbaumgartner/pi-table";

type Issue = { title: string; working: boolean };

// Match only source title text, never the semantic prefix or padded output.
function titleSpans(row: Issue, query: string): readonly CellSpan[] {
  return [
    { text: row.working ? "working · " : "next · ", token: row.working ? "working" : "next" },
    ...matchSpans(row.title, query),
  ];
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
    description: "Semantic prefixes and literal, case-insensitive search highlighting",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;
      await ctx.ui.custom<void>(
        (tui, _theme, keybindings, done) => {
          const input = new Input({ prompt: "Highlight: ", placeholder: "type a title fragment" });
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
            // Pi sets focus on this wrapper; Input needs it to place the IME cursor.
            get focused() {
              return input.focused;
            },
            set focused(value: boolean) {
              input.focused = value;
            },
            render: width => {
              const cancelKeys = keybindings.getKeys("tui.select.cancel").join("/");
              const hint =
                (cancelKeys ? rawKeyHint(cancelKeys, "close") + " · " : "") + "matches ignore case";
              return [...input.render(width), ...table.render(width), truncateToWidth(hint, width)];
            },
            handleInput: data => {
              if (keybindings.matches(data, "tui.select.cancel")) {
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
        },
        { blocked: { kind: "question", message: "Highlight issue titles" } },
      );
    },
  });
}
