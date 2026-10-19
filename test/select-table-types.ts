import { SelectTable, type SelectTableOptions } from "@local/pi-table";

// Public options compose normally while requiring at least one sizing budget.
declare const common: Omit<SelectTableOptions<string>, "maxVisible" | "maxHeight">;
const rowBudget: SelectTableOptions<string> = { ...common, maxVisible: 3 };
const heightBudget: SelectTableOptions<string> = { ...common, maxHeight: 7 };
const bothBudgets: SelectTableOptions<string> = { ...common, maxVisible: 3, maxHeight: 7 };
new SelectTable(rowBudget);
new SelectTable(heightBudget);
new SelectTable(bothBudgets);

function createPicker<Row>(options: SelectTableOptions<Row>): SelectTable<Row> {
  return new SelectTable({ ...options, showPosition: false });
}
createPicker(rowBudget);
createPicker(heightBudget);
createPicker(bothBudgets);

// @ts-expect-error A selector needs a row cap or total-height budget.
const noBudget: SelectTableOptions<string> = common;
// @ts-expect-error The constructor enforces the same public constraint.
new SelectTable(common);
void noBudget;

// Consumer declaration contract with exactOptionalPropertyTypes enabled.
declare const picker: SelectTable<string>;
picker.updatePresentation({ emptyText: undefined });
picker.updatePresentation({ padding: undefined });
picker.updatePresentation({ border: undefined });
picker.updatePresentation({ showHeader: undefined });
picker.updatePresentation({ expand: undefined });
picker.updatePresentation({});
