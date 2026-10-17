import type { SelectTable } from "@local/pi-table";

// Consumer declaration contract with exactOptionalPropertyTypes enabled.
declare const picker: SelectTable<string>;
picker.setOptions({ emptyText: undefined });
picker.setOptions({ padding: undefined });
picker.setOptions({ border: undefined });
picker.setOptions({ showHeader: undefined });
picker.setOptions({ expand: undefined });
picker.setOptions({});
