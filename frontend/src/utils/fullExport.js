import { download } from './exportHelper';

// "Download all app data": turns the server's tables ({ name, columns, rows }) into one Excel workbook (a sheet per table, plus a
// Summary sheet) or one CSV file (every table one after another). Built here, in the browser, so the server only sends plain data.

const SHEET_FORBIDDEN = /[\\/?*[\]:]/g; // characters Excel does not allow in a sheet name
const SHEET_MAX = 31;

/** Sheet names Excel accepts: no forbidden characters, at most 31 long, each different (case-insensitively). */
export const sheetNamesFor = (names) => {
  const used = new Set();
  return names.map((name) => {
    const base = String(name).replace(SHEET_FORBIDDEN, '_').replace(/^'+|'+$/g, '').slice(0, SHEET_MAX) || 'Sheet';
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n += 1) {
      const suffix = `_${n}`;
      candidate = `${base.slice(0, SHEET_MAX - suffix.length)}${suffix}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
};

/** A readable title for a table: "chatmessages" stays recognisable, "hrsettings" too - the stored name is what an Admin may search for. */
const NOTE_BY_TABLE = {
  users: 'Login emails and ids. "password" holds a scrambled form (a hash) - the real passwords cannot be read by anyone, so use "Forgot password" / an Admin reset for a lost one.',
  media: 'Photo details only (the pictures themselves are in the database backup).',
  chatmessages: 'Readable text of every chat message.',
  hrsettings: 'HR policy. The email (SMTP) password is not included.'
};

const dateStamp = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

export const exportFileName = (kind, generatedAt) => `7Heaven_all_data_${dateStamp(generatedAt)}.${kind}`;

const summaryRows = (payload, sheets) => {
  const rows = [['Table', 'Sheet name', 'Rows', 'Note']];
  payload.collections.forEach((c, i) => {
    const note = [NOTE_BY_TABLE[c.name], c.truncated ? `Only the first ${c.rows.length} of ${c.count} rows are included.` : ''].filter(Boolean).join(' ');
    rows.push([c.name, sheets[i], c.rows.length, note]);
  });
  return rows;
};

/** One Excel workbook: a Summary sheet, then a sheet per table with the column names in the first row. */
export const buildWorkbook = (XLSX, payload) => {
  const sheets = sheetNamesFor(payload.collections.map((c) => c.name));
  const workbook = XLSX.utils.book_new();
  const summary = XLSX.utils.aoa_to_sheet([
    ['7Heaven CRM - all app data'],
    [`Downloaded ${payload.generatedAt ? new Date(payload.generatedAt).toLocaleString() : ''}${payload.generatedBy ? ` by ${payload.generatedBy}` : ''}`],
    ['Private: this file holds customer and staff details. Keep it safe and do not share it.'],
    [],
    ...summaryRows(payload, sheets)
  ]);
  summary['!cols'] = [{ wch: 24 }, { wch: 24 }, { wch: 8 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(workbook, summary, 'Summary');
  payload.collections.forEach((c, i) => {
    const header = c.columns.length ? c.columns : ['(no rows)'];
    const body = c.rows.map((row) => c.columns.map((col) => (row[col] === undefined ? '' : row[col])));
    const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
    sheet['!cols'] = header.map((h) => ({ wch: Math.min(40, Math.max(10, String(h).length + 2)) }));
    // A table called "Summary" would clash with the first sheet; sheetNamesFor made it unique, but the first sheet is added separately.
    XLSX.utils.book_append_sheet(workbook, sheet, sheets[i] === 'Summary' ? 'Summary_2' : sheets[i]);
  });
  return workbook;
};

/** One CSV cell. A text that starts like a spreadsheet formula (=, @, or +/- followed by more than a phone-number's characters) gets a leading ' so Excel never runs it. */
export const csvCell = (value) => {
  if (value === undefined || value === null) return '';
  let text = typeof value === 'string' ? value : String(value);
  if (typeof value === 'string' && /^[=@]/.test(text)) text = `'${text}`;
  else if (typeof value === 'string' && /^[+-]/.test(text) && !/^[+-]?[\d\s().-]+$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Every table in one CSV: "### table (N rows)", the column names, the rows, a blank line, the next table. */
export const buildSingleCsv = (payload) => {
  const lines = ['\uFEFF### 7Heaven CRM - all app data (private: customer and staff details)'];
  for (const c of payload.collections) {
    lines.push('', `### ${c.name} (${c.rows.length} row${c.rows.length === 1 ? '' : 's'}${c.truncated ? ` of ${c.count}` : ''})`);
    if (!c.columns.length) { lines.push('(no rows)'); continue; }
    lines.push(c.columns.map(csvCell).join(','));
    for (const row of c.rows) lines.push(c.columns.map((col) => csvCell(row[col])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
};

/** Saves the data in the chosen format ('xlsx' | 'csv'). Excel's library is only loaded when someone asks for the workbook. */
export const saveAllData = async (payload, kind) => {
  if (kind === 'csv') {
    download(new Blob([buildSingleCsv(payload)], { type: 'text/csv;charset=utf-8;' }), exportFileName('csv', payload.generatedAt));
    return;
  }
  const XLSX = await import('xlsx');
  const bytes = XLSX.write(buildWorkbook(XLSX, payload), { bookType: 'xlsx', type: 'array' });
  download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), exportFileName('xlsx', payload.generatedAt));
};
