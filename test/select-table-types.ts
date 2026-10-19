import type { SelectTable } from "@local/pi-table";

// Consumer declaration contract with exactOptionalPropertyTypes enabled.
declare const picker: SelectTable<string>;
picker.updatePresentation({ emptyText: undefined });
picker.updatePresentation({ padding: undefined });
picker.updatePresentation({ border: undefined });
picker.updatePresentation({ showHeader: undefined });
picker.updatePresentation({ expand: undefined });
picker.updatePresentation({});
