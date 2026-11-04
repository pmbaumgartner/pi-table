import type { CellSpan, CellValue, TableColumn, TableTheme } from "@pmbaumgartner/pi-table";

const spans: readonly CellSpan[] = Object.freeze([
  { text: "working · ", token: "working" },
  { text: "title" },
]);
const richValue: CellValue = spans;
const richColumn: TableColumn<string> = { id: "rich", header: "Rich", value: () => spans };
const richTheme: TableTheme<string> = {
  span: (text, token, context) => {
    const resolved: string | undefined = token;
    const row: string = context.row;
    void resolved;
    void row;
    return text;
  },
};
void [richValue, richColumn, richTheme];

// Compile-time contract: callers choose fixed width OR automatic sizing.
const column = { id: "text", header: "Text", value: (row: string) => row };
const valid: TableColumn<string>[] = [
  column,
  { ...column, width: 10 },
  { ...column, minWidth: 4, maxWidth: 20, grow: 2 },
  { ...column, shrink: false, maxWidth: 20 },
  { ...column, shrink: true },
];
void valid;

const invalid: TableColumn<string>[] = [
  // @ts-expect-error Fixed width excludes automatic minimum.
  { ...column, width: 10, minWidth: 4 },
  // @ts-expect-error Fixed width excludes automatic maximum.
  { ...column, width: 10, maxWidth: 20 },
  // @ts-expect-error Fixed width excludes automatic growth.
  { ...column, width: 10, grow: 2 },
  // @ts-expect-error Fixed width excludes automatic shrink control.
  { ...column, width: 10, shrink: false },
];
void invalid;
