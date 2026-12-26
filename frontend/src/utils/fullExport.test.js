import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSingleCsv, buildWorkbook, csvCell, exportFileName, sheetNamesFor } from './fullExport';

const payload = {
  generatedAt: '2026-03-04T05:06:00.000Z',
  generatedBy: 'Admin One',
  collections: [
    { name: 'users', columns: ['_id', 'email', 'password'], rows: [{ _id: 'u1', email: 'a@x.in', password: '$2b$10$abc' }], count: 1, truncated: false },
    { name: 'guests', columns: ['_id', 'name', 'phone', 'notes'], rows: [{ _id: 'g1', name: 'Rao, "R"', phone: '+91 98765 43210', notes: '=HYPERLINK("x")' }, { _id: 'g2', name: 'Line\nbreak', phone: 5 }], count: 2, truncated: false },
    { name: 'visas', columns: [], rows: [], count: 0, truncated: false }
  ]
};

describe('sheet names', () => {
  it('are valid for Excel, at most 31 long, and never repeated', () => {
    const names = sheetNamesFor(['a/b', 'x'.repeat(40), 'x'.repeat(40), 'Users', 'users', 'q?*[]:']);
    expect(names.every((n) => n.length <= 31 && !/[\\/?*[\]:]/.test(n))).toBe(true);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names[0]).toBe('a_b');
  });
});

describe('the Excel workbook', () => {
  it('has a Summary sheet then one sheet per table, with the column names first and every row after', () => {
    const wb = buildWorkbook(XLSX, payload);
    expect(wb.SheetNames).toEqual(['Summary', 'users', 'guests', 'visas']);
    const rows = (name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
    expect(rows('users')).toEqual([['_id', 'email', 'password'], ['u1', 'a@x.in', '$2b$10$abc']]);
    expect(rows('guests')[1]).toEqual(['g1', 'Rao, "R"', '+91 98765 43210', '=HYPERLINK("x")']);
    expect(rows('guests')[2]).toEqual(['g2', 'Line\nbreak', 5, '']);
    expect(rows('visas')).toEqual([['(no rows)']]);
    const summary = rows('Summary');
    expect(summary.find((r) => r[0] === 'users')).toEqual(['users', 'users', 1, expect.stringMatching(/scrambled/)]);
    expect(summary.find((r) => r[0] === 'guests')[2]).toBe(2);
  });

  it('survives being written and read back as a real .xlsx file', () => {
    const bytes = XLSX.write(buildWorkbook(XLSX, payload), { bookType: 'xlsx', type: 'array' });
    const back = XLSX.read(bytes, { type: 'array' });
    expect(back.SheetNames).toEqual(['Summary', 'users', 'guests', 'visas']);
    expect(XLSX.utils.sheet_to_json(back.Sheets.users)[0].email).toBe('a@x.in');
    // text that looks like a formula stays text in the file: it is stored as a string cell, never as a formula
    expect(back.Sheets.guests.D2.t).toBe('s');
    expect(back.Sheets.guests.D2.f).toBeUndefined();
  });

  it('says so when a table was cut short', () => {
    const wb = buildWorkbook(XLSX, { collections: [{ name: 'big', columns: ['_id'], rows: [{ _id: '1' }], count: 5, truncated: true }] });
    const summary = XLSX.utils.sheet_to_json(wb.Sheets.Summary, { header: 1, defval: '' });
    expect(summary.find((r) => r[0] === 'big')[3]).toMatch(/first 1 of 5/);
  });
});

describe('the single CSV', () => {
  it('holds every table one after another, quoted correctly', () => {
    const csv = buildSingleCsv(payload);
    expect(csv.charCodeAt(0)).toBe(0xfeff); // Excel opens it as UTF-8
    const lines = csv.split('\r\n');
    expect(lines).toContain('### users (1 row)');
    expect(lines).toContain('### guests (2 rows)');
    expect(lines).toContain('### visas (0 rows)');
    expect(lines).toContain('_id,email,password');
    expect(lines).toContain('u1,a@x.in,$2b$10$abc');
    expect(csv).toContain('"Rao, ""R"""');
    expect(csv).toContain('"Line\nbreak"');
  });

  it('never lets a cell run as a spreadsheet formula, but keeps phone numbers as they are', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(1)')).toBe("'@SUM(1)");
    expect(csvCell('-cmd|x')).toBe("'-cmd|x");
    expect(csvCell('+91 98765 43210')).toBe('+91 98765 43210');
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell(7)).toBe('7');
    expect(csvCell(undefined)).toBe('');
  });
});

it('names the files by date', () => {
  expect(exportFileName('xlsx', '2026-03-04T05:06:00.000Z')).toMatch(/^7Heaven_all_data_\d{4}-\d{2}-\d{2}_\d{4}\.xlsx$/);
});
