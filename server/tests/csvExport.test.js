import { describe, it, expect, vi } from 'vitest';
import { toCsv, sendCsv } from '../src/utils/csvExport.js';

// Shared CSV helper (decision 20): REQ-126 schedule activity, REQ-127 financial records.
const BOM = '﻿';
const columns = [
  { header: 'Name', value: (row) => row.name },
  { header: 'Amount', value: (row) => row.amount },
];
const body = (csv) => csv.slice(BOM.length);

describe('toCsv', () => {
  it('writes a BOM, the header row and one CRLF line per row', () => {
    const csv = toCsv(columns, [
      { name: 'Ahmed', amount: 10 },
      { name: 'Mona', amount: 2.5 },
    ]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(body(csv)).toBe('Name,Amount\r\nAhmed,10\r\nMona,2.5\r\n');
  });

  it('writes only the header when there are no rows', () => {
    expect(body(toCsv(columns, []))).toBe('Name,Amount\r\n');
  });

  it('quotes fields with a comma, a quote, CR or LF and doubles inner quotes', () => {
    const csv = toCsv(columns, [
      { name: 'Hassan, Ahmed', amount: 1 },
      { name: 'Say "hi"', amount: 2 },
      { name: 'two\nlines', amount: 3 },
      { name: 'cr\rhere', amount: 4 },
    ]);
    expect(body(csv)).toBe('Name,Amount\r\n"Hassan, Ahmed",1\r\n"Say ""hi""",2\r\n"two\nlines",3\r\n"cr\rhere",4\r\n');
  });

  it('writes null and undefined as empty fields', () => {
    expect(body(toCsv(columns, [{ name: null, amount: undefined }]))).toBe('Name,Amount\r\n,\r\n');
  });

  it.each(['=SUM(A1:A2)', '+1', '-2+3', '@cmd', '\tx'])('prefixes text starting a formula (%j) with a quote', (name) => {
    expect(body(toCsv(columns, [{ name, amount: 1 }])).split('\r\n')[1]).toBe(`'${name},1`);
  });

  it('quotes a prefixed field that also needs quoting', () => {
    expect(body(toCsv(columns, [{ name: '=a,b', amount: 1 }])).split('\r\n')[1]).toBe(`"'=a,b",1`);
  });

  it('leaves numbers untouched, negative ones included', () => {
    expect(body(toCsv(columns, [{ name: 'x', amount: -5 }])).split('\r\n')[1]).toBe('x,-5');
  });
});

describe('sendCsv', () => {
  it('sets the download headers and sends the text', () => {
    const res = { set: vi.fn(), status: vi.fn(() => res), send: vi.fn() };
    sendCsv(res, 'report-2026-11-13.csv', 'a\r\n');
    expect(res.set).toHaveBeenCalledWith({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="report-2026-11-13.csv"',
      'Cache-Control': 'no-store',
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith('a\r\n');
  });
});
