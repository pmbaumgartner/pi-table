import {
  getKeybindings,
  truncateToWidth,
  type Component,
  type KeybindingsManager,
  type SelectListTheme,
} from "@earendil-works/pi-tui";
import { normalizeCellText, singleLineCell } from "./cell-text.js";
import { Table } from "./table.js";
import { tableFrame } from "./frame.js";
import type { CellContext, TableColumn, TableOptions, TableTheme } from "./types.js";

/** Selector options require maxVisible, maxHeight, or both. */
export type SelectTableOptions<Row> = Omit<TableOptions<Row>, "window" | "showRowSeparators"> & {
  /** Positive safe integer row cap, excluding chrome. Required unless maxHeight is supplied. */
  maxVisible?: number;
  /** Nonnegative safe integer line budget for the entire selector, including scroll info. */
  maxHeight?: number;
  /** Pad with unstyled blank lines to maxHeight when supplied (default false). */
  fill?: boolean;
  /** Show the overflow position line (default true); does not affect getPosition(). */
  showPosition?: boolean;
  /** Stable, unique, nonempty IDs. Order and IDs are snapshotted; row references are retained. */
  getRowId: (row: Row) => string;
  selectTheme: SelectListTheme;
  /** Host bindings take precedence over the module-global manager when supplied. */
  keybindings?: Pick<KeybindingsManager, "matches">;
  /** Confirm only the same ID and row reference shown selected in the last successful render. */
  onSelect?: (row: Row) => void;
  onCancel?: () => void;
  onSelectionChange?: (row: Row | null) => void;
  /** When a selected ID disappears, choose its neighbor (default) or clear until navigation. */
  onRemoved?: "neighbor" | "clear";
} & ({ maxVisible: number } | { maxHeight: number });

export interface SelectTableNavigationState {
  canMoveUp: boolean;
  canMoveDown: boolean;
  canPageUp: boolean;
  canPageDown: boolean;
  canConfirm: boolean;
  hasMoreRows: boolean;
}

type Entry<Row> = { id: string; row: Row };
const singleLine = (value: Parameters<typeof normalizeCellText>[0]) =>
  normalizeCellText(value).replace(/\n+/g, " ").trim();

/** Fixed-row-height selector. The screen owns hints, text input, completion and redraws. */
export class SelectTable<Row> implements Component {
  private readonly options: SelectTableOptions<Row>;
  private readonly table: Table<Row>;
  private entries: Entry<Row>[] = [];
  private visible: Entry<Row>[] = [];
  private filter: ((row: Row) => boolean) | undefined;
  private index = -1;
  private renderedSelection: Entry<Row> | undefined;
  private selectionCleared = false;
  private offset = 0;
  private columns: readonly TableColumn<Row>[];
  private tableTheme: TableTheme<Row>;
  private selectTheme: SelectListTheme;
  focused = true;
  /** Synchronous callbacks after state commit; exceptions propagate without rollback. */
  onSelect: ((row: Row) => void) | undefined;
  onCancel: (() => void) | undefined;
  onSelectionChange: ((row: Row | null) => void) | undefined;

  constructor(options: SelectTableOptions<Row>) {
    if (options.maxVisible !== undefined) this.validateMaxVisible(options.maxVisible);
    if (options.maxHeight !== undefined) this.validateMaxHeight(options.maxHeight);
    if (options.maxVisible === undefined && options.maxHeight === undefined) {
      throw new RangeError("SelectTable requires maxVisible or maxHeight.");
    }
    this.options = { ...options };
    this.columns = options.columns.map(column => ({ ...column }));
    this.tableTheme = options.theme ?? {};
    this.selectTheme = options.selectTheme;
    this.table = new Table(this.tableOptions([]));
    this.setRows(options.rows);
    this.onSelect = options.onSelect;
    this.onCancel = options.onCancel;
    this.onSelectionChange = options.onSelectionChange;
  }

  private flattenColumns(columns: readonly TableColumn<Row>[]): TableColumn<Row>[] {
    return columns.map(column => ({
      ...column,
      header: singleLine(column.header),
      value: row => singleLineCell(column.value(row)),
      overflow: "ellipsis",
    }));
  }

  private tableOptions(
    rows: readonly Row[],
    options: SelectTableOptions<Row> = this.options,
  ): TableOptions<Row> {
    return {
      ...options,
      columns: this.flattenColumns(this.columns),
      rows,
      showRowSeparators: false,
      emptyText: singleLine(options.emptyText ?? "No matching rows"),
      theme: {
        ...this.tableTheme,
        cell: (text, context) =>
          this.tableTheme.cell?.(text, {
            ...context,
            selected: context.rowIndex === this.index,
            focused: this.focused,
          }) ?? text,
        ...(this.tableTheme.span
          ? {
              span: (text: string, token: string | undefined, context: CellContext<Row>) =>
                this.tableTheme.span!(text, token, {
                  ...context,
                  selected: context.rowIndex === this.index,
                  focused: this.focused,
                }),
            }
          : {}),
        emptyText: text => this.selectTheme.noMatch(this.tableTheme.emptyText?.(text) ?? text),
      },
    };
  }

  private reconcile(entries: Entry<Row>[], filter: ((row: Row) => boolean) | undefined): void {
    // Evaluate accessors/predicates before committing so failed updates leave selection intact.
    const visible = filter ? entries.filter(entry => filter(entry.row)) : entries.slice();
    const previous = this.visible[this.index];
    const retained = previous ? visible.findIndex(entry => entry.id === previous.id) : -1;
    const cleared =
      retained < 0 &&
      (this.selectionCleared || (previous !== undefined && this.options.onRemoved === "clear"));
    const index =
      retained >= 0
        ? retained
        : cleared
          ? -1
          : Math.min(Math.max(0, this.index), visible.length - 1);
    this.entries = entries;
    this.visible = visible;
    this.filter = filter;
    this.index = index;
    this.selectionCleared = cleared;
    this.table.setRows(visible.map(entry => entry.row));
    this.keepVisible();
    const current = visible[index];
    if (previous?.id !== current?.id || previous?.row !== current?.row) {
      this.onSelectionChange?.(current?.row ?? null);
    }
  }

  /** Preserve the selected ID; otherwise apply onRemoved (neighbor by default). */
  setRows(rows: readonly Row[]): void {
    const ids = new Set<string>();
    const entries = rows.map(row => {
      const id = this.options.getRowId(row);
      if (typeof id !== "string" || id.length === 0 || ids.has(id)) {
        throw new RangeError("SelectTable row IDs must be unique nonempty strings.");
      }
      ids.add(id);
      return { id, row };
    });
    this.reconcile(entries, this.filter);
  }

  /** Filter the full row set, preserving a surviving selection; undefined clears the filter. */
  setFilter(predicate: ((row: Row) => boolean) | undefined): void {
    this.reconcile(this.entries, predicate);
  }

  getSelected(): Row | null {
    return this.visible[this.index]?.row ?? null;
  }

  /** Select a visible ID; unknown or filtered-out IDs leave selection unchanged. */
  select(id: string): void {
    const index = this.visible.findIndex(entry => entry.id === id);
    if (index >= 0) this.moveTo(index);
  }

  /** Move within filtered rows; wrap by default, or clamp with wrap: false. Ignores focus. */
  moveBy(delta: number, { wrap = true }: { wrap?: boolean } = {}): void {
    if (!Number.isSafeInteger(delta)) {
      throw new RangeError("SelectTable movement delta must be a safe integer.");
    }
    const total = this.visible.length;
    if (!total) return;
    if (this.index < 0) {
      if (delta !== 0) this.moveTo(0);
      return;
    }
    const index = wrap
      ? (((this.index + (delta % total)) % total) + total) % total
      : Math.max(0, Math.min(total - 1, this.index + delta));
    this.moveTo(index);
  }

  /** Move one viewport toward the first row, clamping at the boundary. Ignores focus. */
  pageUp(): void {
    this.moveBy(-this.rowCapacity(), { wrap: false });
  }

  /** Move one viewport toward the last row, clamping at the boundary. Ignores focus. */
  pageDown(): void {
    this.moveBy(this.rowCapacity(), { wrap: false });
  }

  private moveTo(index: number): void {
    if (index === this.index || this.visible.length === 0) return;
    this.index = index;
    this.selectionCleared = false;
    this.keepVisible();
    this.onSelectionChange?.(this.getSelected());
  }

  private keepVisible(): void {
    const count = Math.max(1, this.rowCapacity());
    this.offset = Math.max(0, Math.min(this.offset, this.visible.length - count));
    if (this.index < this.offset) this.offset = Math.max(0, this.index);
    if (this.index >= this.offset + count) this.offset = this.index - count + 1;
  }

  private validateMaxVisible(value: number): void {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError("SelectTable maxVisible must be a positive safe integer.");
    }
  }

  private validateMaxHeight(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError("SelectTable maxHeight must be a nonnegative safe integer.");
    }
  }

  private frame() {
    return tableFrame({
      // Headers and data are flattened to one line by this selector, unlike Table.
      headerHeight: this.options.showHeader !== false ? 1 : 0,
      bordered: (this.options.border ?? "none") !== "none",
      hasData: this.visible.length > 0,
      hasEmptyMessage:
        this.visible.length === 0 &&
        singleLine(this.options.emptyText ?? "No matching rows") !== "",
    });
  }

  private rowCapacity(): number {
    const cap = this.options.maxVisible ?? Number.MAX_SAFE_INTEGER;
    if (this.options.maxHeight === undefined) return cap;
    const available = this.options.maxHeight - this.frame().chromeHeight;
    const count = Math.min(cap, available);
    return Math.max(
      0,
      Math.min(
        cap,
        available - (this.options.showPosition !== false && this.visible.length > count ? 1 : 0),
      ),
    );
  }

  /** Resize the row cap without losing selection; any maxHeight budget still applies. */
  setMaxVisible(maxVisible: number): void {
    this.validateMaxVisible(maxVisible);
    this.options.maxVisible = maxVisible;
    this.keepVisible();
  }

  /** Budget all lines. Too little room for a row and chrome renders nothing; cancel still works. */
  setMaxHeight(lines: number): void {
    this.validateMaxHeight(lines);
    this.options.maxHeight = lines;
    this.keepVisible();
  }

  /** One-based position within filtered rows, or zero when there is no selection. */
  getPosition(): { position: number; total: number } {
    return { position: this.index + 1, total: this.visible.length };
  }

  private matchesRenderedSelection(): boolean {
    const selected = this.visible[this.index];
    return (
      selected !== undefined &&
      selected.id === this.renderedSelection?.id &&
      selected.row === this.renderedSelection.row
    );
  }

  getNavigationState(): SelectTableNavigationState {
    const active = this.focused && this.visible.length > 0 && this.rowCapacity() > 0;
    return {
      canMoveUp: active && (this.index < 0 || this.visible.length > 1),
      canMoveDown: active && (this.index < 0 || this.visible.length > 1),
      canPageUp: active && this.index !== 0,
      canPageDown: active && this.index < this.visible.length - 1,
      canConfirm: active && this.matchesRenderedSelection(),
      hasMoreRows: this.visible.length > this.rowCapacity(),
    };
  }

  handleInput = (data: string): void => {
    if (!this.focused) return;
    const kb = this.options.keybindings ?? getKeybindings();
    if (this.rowCapacity() === 0) {
      if (kb.matches(data, "tui.select.cancel")) this.onCancel?.();
      return;
    }
    if (kb.matches(data, "tui.select.up")) {
      this.moveBy(-1);
    } else if (kb.matches(data, "tui.select.down")) {
      this.moveBy(1);
    } else if (kb.matches(data, "tui.select.pageUp")) {
      this.pageUp();
    } else if (kb.matches(data, "tui.select.pageDown")) {
      this.pageDown();
    } else if (kb.matches(data, "tui.select.confirm")) {
      const selected = this.visible[this.index];
      if (selected && this.matchesRenderedSelection()) this.onSelect?.(selected.row);
    } else if (kb.matches(data, "tui.select.cancel")) {
      this.onCancel?.();
    }
  };

  /** Styling-free full-dataset metadata query using render's gutter; never arms confirmation. */
  measure = (width: number) => {
    if (!Number.isSafeInteger(width) || width < 0) {
      throw new RangeError("SelectTable render width must be a nonnegative safe integer.");
    }
    const measurement = this.table.measure(Math.max(0, width - 2));
    const hiddenIds = new Set(measurement.hiddenColumns.map(column => column.id));
    // Layout uses flattened headers; disclosure uses the original column snapshot.
    return {
      hiddenColumns: this.columns
        .filter(column => hiddenIds.has(column.id))
        .map(({ id, header, label }) => ({ id, header, label: label ?? header })),
    };
  };

  render = (width: number): string[] => {
    if (!Number.isSafeInteger(width) || width < 0) {
      throw new RangeError("SelectTable render width must be a nonnegative safe integer.");
    }
    this.renderedSelection = undefined;
    const count = this.rowCapacity();
    if (width === 0 || count === 0) return [];
    let renderedSelection: Entry<Row> | undefined;
    const scrolls = this.options.showPosition !== false && this.visible.length > count;
    const frame = this.frame();
    this.table.setWindow({
      offset: this.offset,
      maxHeight: Math.min(
        Number.MAX_SAFE_INTEGER,
        count + frame.chromeHeight,
        (this.options.maxHeight ?? Number.MAX_SAFE_INTEGER) - (scrolls ? 1 : 0),
      ),
    });
    const contentWidth = Math.max(0, width - 2);
    const window = this.table.getWindow(contentWidth);
    const lines = this.table.render(contentWidth).map((line, lineIndex) => {
      const rowIndex = window.start + lineIndex - frame.firstDataLine;
      const selected =
        window.status === "ready" &&
        lineIndex >= frame.firstDataLine &&
        rowIndex < window.end &&
        rowIndex === this.index;
      if (selected) renderedSelection = this.visible[this.index];
      const prefix = selected ? (this.focused ? "→ " : "• ") : "  ";
      return selected && this.focused
        ? this.selectTheme.selectedPrefix(prefix) + this.selectTheme.selectedText(line)
        : prefix + line;
    });
    if (this.options.fill && this.options.maxHeight !== undefined) {
      const padding = this.options.maxHeight - lines.length - (scrolls ? 1 : 0);
      for (let i = 0; i < padding; i++) lines.push("");
    }
    if (scrolls) {
      lines.push(
        this.selectTheme.scrollInfo(
          truncateToWidth(`  (${this.index + 1}/${this.visible.length})`, width),
        ),
      );
    }
    this.renderedSelection = renderedSelection;
    return lines;
  };

  /** Merge presentation settings; undefined restores defaults. Retain state, adjusting scroll only to fit. */
  updatePresentation(options: {
    [Key in "emptyText" | "padding" | "border" | "showHeader" | "expand"]?:
      TableOptions<Row>[Key] | undefined;
  }): void {
    // Runtime defaults already handle explicit undefined; keep constructor option types strict.
    const next = { ...this.options, ...options } as SelectTableOptions<Row>;
    // Table validates before committing; a rejected update leaves both configurations intact.
    this.table.replaceOptions(
      this.tableOptions(
        this.visible.map(entry => entry.row),
        next,
      ),
    );
    Object.assign(this.options, options);
    this.keepVisible();
  }

  setColumns(columns: readonly TableColumn<Row>[]): void {
    const next = columns.map(column => ({ ...column }));
    this.table.setColumns(this.flattenColumns(next));
    this.columns = next;
  }

  setTheme(theme: TableTheme<Row>, selectTheme: SelectListTheme = this.selectTheme): void {
    this.tableTheme = theme;
    this.selectTheme = selectTheme;
    this.table.setTheme(this.tableOptions([]).theme!);
  }

  invalidate = (): void => {
    this.table.invalidate();
  };
}
