// The values endpoint has no conditional PUT. A matching read does not lock the
// range. Never compensate for a mismatch by writing over another editor's work.
export const verifiedWrite = {
  method: "GET/PUT/GET", path: "params {spreadsheet,range:'sheetId!A1:B2'}",
  body: ["expected", "values"],
  example: "Equal rectangular matrices of plain nonempty text (max 1000 characters) or numbers, up to 100 cells. No formulas or merges. Non-atomic. Only verified confirms readback. Never retry automatically.",
};

function columnNumber(letters) {
  let n = 0;
  for (const letter of letters) n = n * 26 + letter.charCodeAt(0) - 64;
  return n;
}

function columnName(n) {
  let name = "";
  while (n > 0) {
    n--;
    name = String.fromCharCode(65 + n % 26) + name;
    n = Math.floor(n / 26);
  }
  return name;
}

function supported(value) {
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  return typeof value === "string" && value.length <= 1000 && value.isWellFormed() &&
    value.trim() !== "" && !/^\s*=/.test(value) && !value.includes("\0");
}

function matrix(input, { rows, columns }) {
  if (!Array.isArray(input) || input.length !== rows) return null;
  const copy = [];
  for (let r = 0; r < rows; r++) {
    const row = input[r];
    if (!Array.isArray(row) || row.length !== columns) return null;
    const cells = [];
    for (let c = 0; c < columns; c++) {
      const value = row[c];
      if (!supported(value)) return null;
      cells.push(value);
    }
    copy.push(cells);
  }
  return copy;
}

export function prepareSheetWrite({ spreadsheet, range }, body) {
  const match = typeof range === "string" &&
    /^([A-Za-z0-9_-]{1,250})!([A-Za-z]{1,3})([1-9]\d{0,5}):([A-Za-z]{1,3})([1-9]\d{0,5})$/.exec(range);
  if (!match || typeof spreadsheet !== "string" || !/^[A-Za-z0-9_-]{1,250}$/.test(spreadsheet))
    throw Error("Invalid Lark sheet target");
  const [, sheet, left, top, right, bottom] = match;
  const first = columnNumber(left.toUpperCase()), last = columnNumber(right.toUpperCase());
  const rows = Number(bottom) - Number(top) + 1, columns = last - first + 1;
  if (rows < 1 || columns < 1 || rows * columns > 100 || last > 256 || Number(bottom) > 100000)
    throw Error("Invalid Lark sheet bounds");
  const target = { spreadsheet, sheet, rows, columns, first, top: Number(top),
    range: sheet + "!" + left.toUpperCase() + top + ":" + right.toUpperCase() + bottom };
  const expected = matrix(body?.expected, target), values = matrix(body?.values, target);
  if (!expected || !values) throw Error("Invalid Lark sheet matrices");
  return { ...target, expected, values };
}

// V2 values omit merges, including when only the anchor is in range. Check
// V3 sheet metadata after comparison so a stale edit makes no further request.
export function writableSheet({ sheet, first, top, rows, columns }, data) {
  const tab = data?.sheet;
  const grid = tab?.grid_properties;
  if (tab?.sheet_id !== sheet || tab.resource_type !== "sheet" ||
      !Number.isSafeInteger(grid?.row_count) || grid.row_count < top + rows - 1 ||
      !Number.isSafeInteger(grid.column_count) || grid.column_count < first + columns - 1) return false;
  if (tab.merges === undefined) return true;
  return Array.isArray(tab.merges) && tab.merges.every(merge => {
    if (!merge) return false;
    const { start_row_index: r, end_row_index: endR, start_column_index: c, end_column_index: endC } = merge;
    // Treat the final zero-based index as included, conservatively.
    return [r, endR, c, endC].every(n => Number.isSafeInteger(n) && n >= 0) &&
      r <= endR && c <= endC &&
      (endR < top - 1 || r >= top - 1 + rows || endC < first - 1 || c >= first - 1 + columns);
  });
}

export function matchesReceipt(edit, data) {
  return data?.spreadsheetToken === edit.spreadsheet && data.updatedRange === edit.range &&
    data.updatedRows === edit.rows && data.updatedColumns === edit.columns &&
    data.updatedCells === edit.rows * edit.columns;
}

export function differences(edit, data, expected) {
  const block = data?.valueRange;
  if (data?.spreadsheetToken !== edit.spreadsheet || block?.range !== edit.range ||
      block.majorDimension !== "ROWS") return null;
  const actual = matrix(block.values, edit);
  if (!actual) return null;
  const cells = [];
  for (let r = 0; r < edit.rows; r++)
    for (let c = 0; c < edit.columns; c++)
      if (actual[r][c] !== expected[r][c]) cells.push(columnName(edit.first + c) + (edit.top + r));
  return cells;
}
