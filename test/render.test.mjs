import assert from "node:assert/strict";
import test from "node:test";
import { Box, visibleWidth } from "@earendil-works/pi-tui";
import { Table } from "../dist/index.js";

const columns = [
  { id: "name", header: "Name", width: 5, overflow: "ellipsis", value: row => row.name },
  {
    id: "count",
    header: "N",
    width: 3,
    overflow: "ellipsis",
    align: "right",
    value: row => row.count,
  },
];

test("headers, left/right alignment, default padding and caller row order", () => {
  const rows = Object.freeze([
    Object.freeze({ name: "Zed", count: 0 }),
    Object.freeze({ name: "Amy", count: 12 }),
  ]);
  const table = new Table({ columns, rows });
  assert.deepEqual(table.render(20), ["Name    N", "Zed     0", "Amy    12"]);
  assert.deepEqual(rows, [
    { name: "Zed", count: 0 },
    { name: "Amy", count: 12 },
  ]);
});

test("headers can be hidden and horizontal padding configured", () => {
  const table = new Table({
    columns,
    rows: [{ name: "A", count: 2 }],
    showHeader: false,
    padding: 0,
  });
  assert.deepEqual(table.render(8), ["A      2"]);
  const padded = new Table({ columns, rows: [], emptyText: "", padding: 2 });
  assert.deepEqual(padded.render(10), ["Name     N"]);
  assert.deepEqual(padded.render(9), ["Name "]);
  assert.deepEqual(
    new Table({
      columns: [{ id: "a", header: "H", width: 1, value: row => row }],
      rows: ["x"],
      padding: 10_000,
    }).render(1),
    ["H", "x"],
  );
});

test("multiline headers and rows use maximum cell height and top alignment", () => {
  const table = new Table({
    columns: [
      { id: "a", header: "A\nB", width: 3, value: row => row.a },
      { id: "b", header: "C", width: 2, align: "right", value: row => row.b },
    ],
    rows: [
      { a: "x\ny\n", b: "1" },
      { a: "z", b: "2\n3" },
    ],
    padding: 0,
  });
  assert.deepEqual(table.render(5), [
    "A   C",
    "B    ",
    "x   1",
    "y    ",
    "     ",
    "z   2",
    "    3",
  ]);
});

test("normalization is applied to headers and accessor values before layout", () => {
  const table = new Table({
    columns: [{ id: "a", header: "\x1b[31mH\x1b[0m\r\nI", width: 6, value: row => row }],
    rows: ["\x1b]52;c;c2VjcmV0\x07a\tb\r\x00c", "**x**"],
    padding: 0,
  });
  assert.deepEqual(table.render(6), ["H     ", "I     ", "a    b", "c     ", "**x** "]);
});

test("zero, false and nullish cells retain literal value semantics", () => {
  const table = new Table({
    columns: [{ id: "value", header: "", width: 5, value: row => row }],
    rows: [0, false, null, undefined],
    showHeader: false,
    padding: 0,
  });
  assert.deepEqual(table.render(5), ["0    ", "false", "     ", "     "]);
});

test("narrow layouts return a bounded notice and width zero returns no lines", () => {
  const table = new Table({ columns, rows: [{ name: "too long", count: 1000 }] });
  assert.deepEqual(table.render(0), []);
  assert.deepEqual(table.render(8), ["Name ", "to..."]);
  assert.deepEqual(table.render(1), ["."]);
  assert.deepEqual(table.render(9), ["Name    N", "to... ..."]);
  const required21 = new Table({
    columns: [{ id: "name", header: "Name", width: 21, value: row => row }],
    rows: [],
    emptyText: "",
  });
  assert.deepEqual(required21.render(18), ["Needs width 21"]);
  assert.deepEqual(required21.render(10), ["Needs w..."]);
  assert.deepEqual(required21.render(1), ["."]);
  assert.deepEqual(required21.render(0), []);
  assert.deepEqual(required21.render(20), ["Needs width 21"]);
  assert.deepEqual(required21.render(21), ["Name                 "]);
});

test("Unicode overflow stays width-bounded even when a wide glyph cannot fit", () => {
  for (const contentWidth of [1, 2, 3, 4, 8]) {
    const table = new Table({
      columns: [{ id: "text", header: "東京", width: contentWidth, value: row => row }],
      rows: ["東京", "👩‍💻abc", "e\u0301abcd", "long-token\n界"],
      padding: 0,
    });
    for (let available = 0; available <= 12; available++) {
      for (const line of table.render(available)) {
        assert.ok(visibleWidth(line) <= available, JSON.stringify({ line, available }));
      }
    }
    if (contentWidth === 1) {
      assert.deepEqual(table.render(1).slice(0, 2), ["?", "?"]);
    }
  }
});

test("no columns produce no lines and zero rows can still render headers", () => {
  assert.deepEqual(new Table({ columns: [], rows: [1] }).render(10), []);
  assert.deepEqual(
    new Table({ columns, rows: [], emptyText: "", showHeader: false }).render(12),
    [],
  );
  assert.deepEqual(new Table({ columns, rows: [], emptyText: "" }).render(12), ["Name    N"]);
});

const auto = (id, extra = {}) => ({
  id,
  header: id,
  value: row => row[id],
  overflow: "ellipsis",
  ...extra,
});

test("mixed sizing measures individual normalized lines and hidden headers", () => {
  const table = new Table({
    columns: [auto("long header", { width: 2 }), auto("a"), auto("b", { maxWidth: 3 })],
    rows: [{ a: "界\nx", b: "abcdef" }],
    padding: 0,
    showHeader: false,
  });
  assert.deepEqual(table.render(20), ["  界...", "  x    "]);
});

test("natural deficits are proportional with column-order remainder ties", () => {
  const table = new Table({
    columns: [auto("a"), auto("b"), auto("c")],
    rows: [{ a: "AAAA", b: "BBBB", c: "CC" }],
    padding: 0,
    showHeader: false,
  });
  assert.deepEqual(table.render(9), ["AAAA...CC"]);
  assert.deepEqual(table.render(3), ["..."]);
  table.setRows([{ a: "AA", b: "BBBBB", c: "CC" }]);
  // Deficits 1:4:1 have equal remainders, despite different whole shares.
  assert.deepEqual(table.render(7), ["AAB...."]);
});

test("expansion respects caps and grow zero without suppressing natural sizing", () => {
  const table = new Table({
    columns: [auto("a", { grow: 0 }), auto("b", { grow: 2, maxWidth: 4 }), auto("c")],
    rows: [{ a: "AA", b: "B", c: "C" }],
    padding: 0,
    showHeader: false,
    expand: true,
  });
  assert.deepEqual(table.render(12), ["AAB   C     "]);
  assert.deepEqual(table.render(4), ["AABC"]);
});

test("bounded weights redistribute surplus after reaching a cap", () => {
  const table = new Table({
    columns: [auto("a", { grow: 1_000, maxWidth: 2 }), auto("b", { grow: 0.001 })],
    rows: [],
    emptyText: "",
    padding: 0,
    expand: true,
  });
  assert.deepEqual(table.render(10), ["a b       "]);
});

test("column sizing accepts the maximum width and preserves minimums", () => {
  for (const sizing of [
    { width: 10_000 },
    { minWidth: 10_000 },
    { maxWidth: 10_000, grow: 1_000 },
  ]) {
    const table = new Table({
      columns: [auto("a", sizing)],
      rows: [],
      emptyText: "",
      padding: 0,
      expand: true,
    });
    assert.deepEqual(table.render(10_000), ["a" + " ".repeat(9_999)]);
  }
});

test("fractional grow weights share surplus with column-order ties", () => {
  const table = new Table({
    columns: [auto("a", { grow: 0.5 }), auto("b", { grow: 1.5 })],
    rows: [],
    emptyText: "",
    padding: 0,
    expand: true,
  });
  assert.deepEqual(table.render(8), ["a  b    "]);
});

test("invalid configuration rejects eagerly and failed setColumns is atomic", () => {
  const invalid = [
    { width: 0 },
    { width: 1.5 },
    { width: Infinity },
    { width: 2, grow: 0 },
    { width: 2, minWidth: 1 },
    { width: 2, maxWidth: 3 },
    { minWidth: 0 },
    { maxWidth: 0 },
    { minWidth: 3, maxWidth: 2 },
    { grow: -1 },
    { grow: NaN },
    { grow: Infinity },
    { width: 10_001 },
    { minWidth: 10_001 },
    { maxWidth: 10_001 },
    { grow: 1_001 },
  ];
  const table = new Table({ columns: [auto("a")], rows: [], emptyText: "", padding: 0 });
  const diagnostic = config => error => {
    assert.ok(error instanceof RangeError);
    assert.ok(error.message.includes("offending-column"));
    for (const option of Object.keys(config)) assert.ok(error.message.includes(option));
    return true;
  };
  for (const config of invalid) {
    const columns = [auto("valid-column"), auto("offending-column", config)];
    assert.throws(() => new Table({ columns, rows: [], emptyText: "" }), diagnostic(config));
    assert.throws(() => table.setColumns(columns), diagnostic(config));
    assert.throws(() => table.setOptions({ columns, rows: [] }), diagnostic(config));
    assert.deepEqual(table.render(10), ["a"]);
  }
  const duplicates = [auto("valid-column"), auto("offending-column"), auto("offending-column")];
  assert.throws(() => new Table({ columns: duplicates, rows: [] }), diagnostic({ id: true }));
  assert.throws(() => table.setColumns(duplicates), diagnostic({ id: true }));
  assert.throws(
    () => table.setOptions({ columns: duplicates, rows: [] }),
    diagnostic({ id: true }),
  );
  assert.deepEqual(table.render(11), ["a"]);
  const globalDiagnostic = option => error => {
    assert.ok(error instanceof RangeError);
    assert.ok(error.message.toLowerCase().includes(option));
    assert.ok(!error.message.toLowerCase().includes("column"));
    return true;
  };
  for (const padding of [-1, 0.5, Infinity, 10_001])
    assert.throws(
      () => new Table({ columns: [], rows: [], emptyText: "", padding }),
      globalDiagnostic("padding"),
    );
  for (const width of [-1, 0.5, Infinity, 10_001])
    assert.throws(() => table.render(width), globalDiagnostic("width"));
});

test("impossible minima report exact required width without calling accessors", () => {
  const table = new Table({
    columns: [
      auto("a", {
        minWidth: 30,
        value: () => {
          throw Error("must not run");
        },
      }),
    ],
    rows: [1],
  });
  assert.deepEqual(table.render(29), ["Needs width 30"]);
  const padded = new Table({
    columns: [auto("a", { width: 10_000 })],
    rows: [],
    emptyText: "",
    padding: 10_000,
    border: "ascii",
  });
  assert.deepEqual(padded.render(40), ["Needs width 30002"]);
});

const single = (text, width, extra = {}) =>
  new Table({
    columns: [{ id: "text", header: "", width, value: row => row, ...extra }],
    rows: [text],
    showHeader: false,
    padding: 0,
  }).render(width);

test("default wrapping preserves words, long tokens and explicit blank lines", () => {
  assert.deepEqual(single("hello world again", 5), ["hello", "world", "again"]);
  assert.deepEqual(single("abcdefghij", 4), ["abcd", "efgh", "ij  "]);
  assert.deepEqual(single("abcdef\n\nx\n", 3), ["abc", "def", "   ", "x  ", "   "]);
});

test("wrapping retains Unicode graphemes and later content in narrow columns", () => {
  assert.deepEqual(single("東京abc", 2), ["東", "京", "ab", "c "]);
  assert.deepEqual(single("e\u0301abc", 2), ["e\u0301a", "bc"]);
  assert.deepEqual(single("👩‍💻abc", 2), ["👩‍💻", "ab", "c "]);
  assert.deepEqual(single("界ab👩‍💻cd", 1), ["?", "a", "b", "?", "c", "d"]);
  assert.deepEqual(single("\x1b[31m界\x1b[0m\x00ab", 1), ["?", "a", "b"]);
});

test("ellipsis is visible, grapheme-safe and retains explicit line structure", () => {
  assert.deepEqual(single("abcdef\n\nx", 3, { overflow: "ellipsis" }), ["...", "   ", "x  "]);
  assert.deepEqual(single("界abc", 1, { overflow: "ellipsis" }), ["."]);
  assert.deepEqual(single("e\u0301abcdef", 5, { overflow: "ellipsis" }), ["e\u0301a..."]);
});

test("assembled rows remain bounded when combining clusters join cell boundaries", () => {
  for (const overflow of ["wrap", "ellipsis"]) {
    for (const padding of [0, 1]) {
      const table = new Table({
        columns: [
          { id: "a", header: "", width: 1, value: () => "x", overflow },
          { id: "b", header: "", width: 1, value: () => "\u0301\u093e", overflow },
        ],
        rows: [{}],
        showHeader: false,
        padding,
      });
      const width = 2 + padding;
      const lines = table.render(width);
      assert.equal(lines.length, 1);
      assert.ok(visibleWidth(lines[0]) <= width);
      assert.ok(lines[0].includes("\u0301\u093e"));
    }
  }
});

test("empty messages follow headers and use allocated table width", () => {
  const options = {
    columns: [{ id: "a", header: "H", width: 8, value: row => row }],
    rows: [],
    padding: 0,
  };
  assert.deepEqual(new Table(options).render(80), ["H       ", "No rows"]);
  assert.deepEqual(new Table({ ...options, showHeader: false }).render(80), ["No rows"]);
  assert.deepEqual(
    new Table({ ...options, emptyText: "\x1b[31mabcdefghijk\x1b[0m\r\n\rX\tY\x00" }).render(80),
    ["H       ", "abcde...", "", "X    Y"],
  );
  for (const emptyText of ["", "\x1b[31m\x1b[0m\x00"]) {
    assert.deepEqual(new Table({ ...options, emptyText }).render(80), ["H       "]);
  }
  assert.deepEqual(new Table({ ...options, emptyText: "hello" }).render(1), ["."]);
  assert.deepEqual(new Table({ ...options, columns: [], emptyText: "hello" }).render(80), []);
  assert.deepEqual(new Table(options).render(0), []);
});

test("empty messages align with padded cells and style the full spanning segment", () => {
  const seen = [];
  const options = {
    columns: [auto("a", { header: "H", width: 2 })],
    rows: [],
    border: "ascii",
    emptyText: "abcdef\n\nx",
    theme: {
      emptyText: text => {
        seen.push(text);
        return text;
      },
    },
  };
  assert.deepEqual(new Table(options).render(6), [
    "+----+",
    "| H  |",
    "+----+",
    "| ...|",
    "|    |",
    "| x  |",
    "+----+",
  ]);
  assert.deepEqual(seen, [" ...", "    ", " x  "]);
  assert.deepEqual(new Table({ ...options, padding: 2, border: "none" }).render(6), [
    "H ",
    "..",
    "",
    "x",
  ]);
  assert.deepEqual(new Table({ ...options, padding: 0, showHeader: false }).render(4), [
    "+--+",
    "|..|",
    "|  |",
    "|x |",
    "+--+",
  ]);
});

test("empty-message allocation includes its indent without expanding to the component width", () => {
  const options = { columns: [auto("a", { header: "H" })], rows: [], emptyText: "abcdef" };
  assert.deepEqual(new Table(options).render(80), ["H     ", "abcdef"]);
  assert.deepEqual(new Table({ ...options, border: "ascii", showHeader: false }).render(9), [
    "+-------+",
    "| abcdef|",
    "+-------+",
  ]);
  assert.deepEqual(new Table({ ...options, border: "ascii", showHeader: false }).render(5), [
    "+---+",
    "| ..|",
    "+---+",
  ]);
});

test("automatic empty tables size normalized spanning messages even without headers", () => {
  const options = { columns: [auto("name", { header: "Name" })], rows: [], padding: 0 };
  assert.deepEqual(new Table({ ...options, showHeader: false }).render(80), ["No rows"]);
  assert.deepEqual(new Table(options).render(80), ["Name   ", "No rows"]);
  assert.deepEqual(new Table({ ...options, showHeader: false }).render(4), ["N..."]);
  const normalized = new Table({
    ...options,
    showHeader: false,
    emptyText: "\x1b[31m東京\x1b[0m\r\n\rX\tY\x00\n",
  });
  assert.deepEqual(normalized.render(80), ["東京", "", "X    Y", ""]);
  assert.deepEqual(new Table({ ...options, emptyText: "\x1b[31m\x00" }).render(80), ["Name"]);
});

test("spanning deficits share automatic capacity with caps, fixed widths and overhead", () => {
  const options = {
    columns: [auto("a", { width: 2 }), auto("b", { maxWidth: 2, grow: 0 }), auto("c", { grow: 0 })],
    rows: [],
    border: "ascii",
    emptyText: "abcdefghijklmnop",
  };
  assert.deepEqual(new Table(options).render(80), [
    "+----+----+-------+",
    "| a  | b  | c     |",
    "+----+----+-------+",
    "| abcdefghijklmnop|",
    "+-----------------+",
  ]);
  const constrained = new Table(options).render(16);
  assert.deepEqual(constrained, [
    "+----+----+----+",
    "| a  | b  | c  |",
    "+----+----+----+",
    "| abcdefghij...|",
    "+--------------+",
  ]);
  assert.ok(constrained.every(line => visibleWidth(line) <= 16));
  const capped = new Table({
    ...options,
    columns: [options.columns[0], options.columns[1], auto("c", { maxWidth: 3 })],
  }).render(80);
  assert.equal(capped[1], "| a  | b  | c   |");
  assert.equal(capped[3], "| abcdefghijk...|");
  // Equal shares leave the odd column to the first automatic column.
  assert.deepEqual(
    new Table({ columns: [auto("a"), auto("b")], rows: [], padding: 0, emptyText: "12345" }).render(
      80,
    ),
    ["a  b ", "12345"],
  );
});

test("border presets frame centered padded columns and separate logical rows", () => {
  const options = {
    columns: [
      { id: "a", header: "A", width: 3, align: "center", value: r => r.a },
      { id: "b", header: "B", width: 2, value: r => r.b },
    ],
    rows: [
      { a: "x\ny", b: "z" },
      { a: "q", b: "r" },
    ],
    showRowSeparators: true,
  };
  const square = [
    "┌─────┬────┐",
    "│  A  │ B  │",
    "├─────┼────┤",
    "│  x  │ z  │",
    "│  y  │    │",
    "├─────┼────┤",
    "│  q  │ r  │",
    "└─────┴────┘",
  ];
  assert.deepEqual(new Table({ ...options, border: "square" }).render(12), square);
  assert.deepEqual(
    new Table({ ...options, border: "rounded" }).render(12),
    square.map(s => s.replace("┌", "╭").replace("┐", "╮").replace("└", "╰").replace("┘", "╯")),
  );
  assert.deepEqual(
    new Table({ ...options, border: "ascii" }).render(12),
    square.map(s =>
      s
        .replace(/[┌┬┐├┼┤└┴┘]/g, "+")
        .replace(/─/g, "-")
        .replace(/│/g, "|"),
    ),
  );
  assert.deepEqual(new Table({ ...options, border: "none", padding: 0 }).render(5), [
    " A B ",
    " x z ",
    " y   ",
    "─────",
    " q r ",
  ]);
});

test("bordered empty bodies span columns with appropriate joins and suppressed states", () => {
  const options = {
    columns: [
      { id: "a", header: "A", width: 2, value: r => r },
      { id: "b", header: "B", width: 2, value: r => r },
    ],
    rows: [],
    border: "square",
    padding: 0,
    emptyText: "abcdef\nx",
  };
  assert.deepEqual(new Table(options).render(7), [
    "┌──┬──┐",
    "│A │B │",
    "├──┴──┤",
    "│ab...│",
    "│x    │",
    "└─────┘",
  ]);
  assert.deepEqual(new Table({ ...options, showHeader: false }).render(7), [
    "┌─────┐",
    "│ab...│",
    "│x    │",
    "└─────┘",
  ]);
  assert.deepEqual(new Table({ ...options, emptyText: "" }).render(7), [
    "┌──┬──┐",
    "│A │B │",
    "└──┴──┘",
  ]);
  assert.deepEqual(new Table({ ...options, showHeader: false, emptyText: "" }).render(7), []);
  assert.deepEqual(new Table({ ...options, showHeader: false, rows: ["x", "y"] }).render(7), [
    "┌──┬──┐",
    "│x │x │",
    "│y │y │",
    "└──┴──┘",
  ]);
});

test("center alignment puts the odd spare space on the right", () => {
  const table = new Table({
    columns: [{ id: "a", header: "", width: 4, align: "center", value: r => r }],
    rows: ["x"],
    showHeader: false,
    padding: 0,
  });
  assert.deepEqual(table.render(4), [" x  "]);
});

test("border overhead is required and all narrow styled states remain bounded", () => {
  let calls = 0;
  const columns = [
    {
      id: "a",
      header: "界\nA",
      minWidth: 2,
      value: r => {
        calls++;
        return r;
      },
    },
    { id: "b", header: "B", minWidth: 2, value: r => r },
  ];
  assert.deepEqual(new Table({ columns, rows: ["x"], border: "ascii", padding: 0 }).render(3), [
    "...",
  ]);
  assert.equal(calls, 0);
  assert.equal(
    new Table({ columns, rows: ["x"], border: "ascii", padding: 0 }).render(25)[0],
    "+--+--+",
  );
  for (const border of ["none", "square", "rounded", "ascii"]) {
    for (const showHeader of [true, false])
      for (const padding of [0, 1, 2]) {
        for (const rows of [[], ["界🙂\nx", "y"]])
          for (const emptyText of ["", "界🙂\nlong message"]) {
            const table = new Table({
              columns,
              rows,
              border,
              padding,
              showHeader,
              emptyText,
              showRowSeparators: true,
              expand: true,
            });
            for (let width = 0; width <= 24; width++) {
              for (const line of table.render(width))
                assert.ok(visibleWidth(line) <= width, `${border}: ${width}: ${line}`);
            }
          }
      }
  }
});

// Interpret observable SGR state at each visible character, including padding.
function sgrCells(line) {
  let fg = null,
    bg = null,
    bold = false;
  const cells = [];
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
    } else cells.push({ text: token, fg, bg });
  }
  return { cells, fg, bg, bold };
}

test("empty-message styling callbacks receive normalized physical lines and close spanning styles", () => {
  const options = {
    columns: [auto("a", { width: 5 })],
    rows: [],
    border: "ascii",
    padding: 0,
    showHeader: false,
    emptyText: "\x1b[31mabcdef\x1b[0m\n\nx",
  };
  const plain = new Table(options).render(7);
  assert.deepEqual(new Table({ ...options, theme: { emptyText: t => t } }).render(7), plain);
  const seen = [];
  const table = new Table({
    ...options,
    theme: {
      emptyText: (...args) => {
        seen.push(args);
        return "\x1b[37;44m" + args[0] + "\x1b[39;49m";
      },
      cell: () => {
        throw Error("empty message must not use cell context");
      },
      border: t => "\x1b[34m" + t + "\x1b[39m",
    },
  });
  const lines = table.render(7);
  assert.deepEqual(seen, [["ab..."], ["     "], ["x    "]]);
  assert.deepEqual(
    lines.map(l =>
      sgrCells(l)
        .cells.map(c => c.text)
        .join(""),
    ),
    plain,
  );
  for (const line of lines.slice(1, -1)) {
    const state = sgrCells(line + "!");
    assert.ok(state.cells.slice(1, 6).every(c => c.fg === 37 && c.bg === 44));
    for (const c of state.cells.filter(c => c.text === "|")) {
      assert.equal(c.fg, 34);
      assert.equal(c.bg, null);
    }
    assert.deepEqual(state.cells.at(-1), { text: "!", fg: null, bg: null });
  }
  table.setTheme({ emptyText: t => "\x1b[32m" + t + "\x1b[39m" });
  assert.equal(sgrCells(table.render(7)[1]).cells[1].fg, 32);
  const bare = new Table({
    ...options,
    border: "none",
    theme: {
      emptyText: t => "\x1b[37m" + t + "\x1b[39m",
    },
  }).render(5);
  assert.deepEqual(
    bare.map(l =>
      sgrCells(l)
        .cells.map(c => c.text)
        .join(""),
    ),
    ["ab...", "", "x"],
  );
  assert.ok(bare.every(l => sgrCells(l + "!").cells.at(-1).fg === null));
});

test("styling contexts cover padded multiline fillers and style cells, headers and borders", () => {
  const rows = [
    { a: "\x1b[35mx\x1b[0m\ny", b: "z\x00" },
    { a: "q", b: "r" },
  ];
  const seen = [],
    headers = [];
  const options = {
    columns: [auto("a", { header: "A\nB", width: 2 }), auto("b", { width: 2 })],
    rows,
    border: "ascii",
  };
  const plain = new Table(options).render(11);
  assert.deepEqual(
    new Table({ ...options, theme: { cell: t => t, header: t => t, border: t => t } }).render(11),
    plain,
  );
  const table = new Table({
    ...options,
    theme: {
      header: (text, id) => {
        headers.push([text, id]);
        return "\x1b[33m" + text + "\x1b[39m";
      },
      cell: (text, context) => {
        seen.push([text, context]);
        return context.columnId === "a" ? "\x1b[31;44m" + text + "\x1b[39;49m" : text;
      },
    },
  });
  const lines = table.render(11);
  assert.deepEqual(
    lines.map(l =>
      sgrCells(l)
        .cells.map(c => c.text)
        .join(""),
    ),
    plain,
  );
  assert.deepEqual(
    headers.map(h => h[1]),
    ["a", "b", "a", "b"],
  );
  assert.equal(headers[3][0], "    ");
  assert.deepEqual(
    seen.map(([text, c]) => [text, c.rowIndex, c.columnId]),
    [
      [" x  ", 0, "a"],
      [" z  ", 0, "b"],
      [" y  ", 0, "a"],
      ["    ", 0, "b"],
      [" q  ", 1, "a"],
      [" r  ", 1, "b"],
    ],
  );
  for (const [, c] of seen) assert.equal(c.row, rows[c.rowIndex]);
  for (const line of lines) {
    const state = sgrCells(line + "!");
    assert.deepEqual(state.cells.at(-1), { text: "!", fg: null, bg: null });
    for (const c of state.cells.filter(c => c.text === "|")) assert.equal(c.fg, null);
    assert.ok(visibleWidth(line) <= 11);
  }
  const body = sgrCells(lines[4]).cells;
  assert.ok(body.slice(1, 5).every(c => c.fg === 31 && c.bg === 44));
  assert.ok(body.slice(5).every(c => c.fg === null && c.bg === null));
  table.setTheme({ border: t => "\x1b[32;45m" + t + "\x1b[39;49m" });
  for (const line of table.render(11)) {
    const state = sgrCells(line + "!");
    assert.equal(state.cells.at(-1).bg, null);
    for (const c of state.cells.filter(c => c.text === "|")) assert.equal(c.bg, 45);
  }
});

test("current styling callbacks rebuild on invalidation; empty text and clipped lines stay neutral", () => {
  let color = 31;
  const options = {
    columns: [auto("a", { width: 1 }), auto("b", { width: 1 })],
    rows: [{ a: "x", b: "y" }],
    padding: 0,
    showHeader: false,
  };
  const table = new Table({ ...options, theme: { cell: t => `\x1b[${color};44m${t}\x1b[39;49m` } });
  for (const next of [31, 32]) {
    color = next;
    table.invalidate();
    const line = table.render(2)[0];
    assert.equal(sgrCells(line).cells[0].fg, next);
    assert.ok(visibleWidth(line) <= 2);
    assert.equal(sgrCells(line + "!").cells.at(-1).bg, null);
  }
  table.setRows([{ a: "x", b: "\u0301\u093e" }]);
  const clipped = table.render(2)[0];
  assert.ok(visibleWidth(clipped) <= 2);
  assert.ok(clipped.includes("x"));
  assert.equal(sgrCells(clipped + "!").cells.at(-1).bg, null);
  const empty = new Table({
    ...options,
    rows: [],
    border: "ascii",
    emptyText: "\x1b]52;c;xxx\x07OK",
    theme: {
      cell: () => {
        throw Error("empty message has no row");
      },
      border: t => "\x1b[34;44m" + t + "\x1b[39;49m",
    },
  }).render(5);
  assert.ok(empty.every(l => !l.includes("]52")));
  const message = sgrCells(empty[1]).cells;
  assert.ok(message.filter(c => c.text === "O" || c.text === "K").every(c => c.bg === null));
});

test("responsive Unicode layout is deterministic after resize and invalidation", () => {
  const rows = Object.freeze([
    Object.freeze({ name: "東京 e\u0301 👩‍💻", count: 0 }),
    Object.freeze({ name: "\x1b]52;c;xxx\x07long-token\nend", count: false }),
  ]);
  const options = {
    columns: [auto("name", { minWidth: 2, grow: 2 }), auto("count", { minWidth: 1 })],
    rows,
    border: "rounded",
    padding: 1,
    expand: true,
  };
  const table = new Table(options);
  for (const width of [0, 8, 12, 20, 60, 80]) {
    const expected = new Table(options).render(width);
    table.render(width + 1);
    assert.deepEqual(table.render(width), expected);
    table.invalidate();
    assert.deepEqual(table.render(width), expected);
    assert.ok(expected.every(line => visibleWidth(line) <= width && !line.includes("\x1b")));
  }
  assert.equal(rows[0].name, "東京 e\u0301 👩‍💻");
  assert.equal(rows[1].name, "\x1b]52;c;xxx\x07long-token\nend");
});

test("real Box preserves its background through styling callbacks and overflow clipping", () => {
  const columns = [auto("a", { header: "A", width: 1 }), auto("b", { header: "B", width: 1 })];
  const theme = {
    header: t => `\x1b[1m${t}\x1b[22m`,
    cell: t => `\x1b[31m${t}\x1b[39m`,
    border: t => `\x1b[34m${t}\x1b[39m`,
    emptyText: t => `\x1b[32m${t}\x1b[39m`,
  };
  for (const rows of [[{ a: "x", b: "y" }], []]) {
    const table = new Table({ columns, rows, theme, border: "ascii", padding: 0 });
    const box = new Box(1, 0, t => `\x1b[44m${t}\x1b[49m`);
    box.addChild(table);
    for (const line of box.render(12)) {
      const state = sgrCells(line);
      assert.ok(state.cells.every(c => c.bg === 44));
      assert.equal(state.fg, null);
      assert.equal(state.bold, false);
    }
    assert.ok(box.render(12)[1].includes("\x1b[1m"));
  }
  const table = new Table({
    columns,
    rows: [{ a: "x", b: "\u0301\u093e" }],
    theme,
    padding: 0,
    showHeader: false,
  });
  const box = new Box(1, 0, t => `\x1b[44m${t}\x1b[49m`);
  box.addChild(table);
  const line = box.render(4)[0];
  assert.ok(visibleWidth(line) <= 4);
  assert.ok(line.includes("x"));
  assert.ok(!line.includes("\x1b[31m"));
  const state = sgrCells(line);
  assert.ok(state.cells.every(c => c.bg === 44 && c.fg === null));
  assert.equal(state.bold, false);
});
