// One CSV export helper for every download (decision 20 in docs/schema.md: REQ-126 schedule activity, REQ-127 financial
// records). Owner: Omar Elhousseiny. Build the text in the service with toCsv(), send it from the controller with sendCsv().
//   const csv = toCsv([{ header: 'Student ID', value: (row) => row.studentId }], rows);
//   sendCsv(res, 'schedule-activity-2026-11-13.csv', csv);

const BOM = '﻿'; // lets Excel read the file as UTF-8 (Arabic names, accents)
const EOL = '\r\n'; // RFC 4180 line ending
const NEEDS_QUOTES = /[",\r\n]/;
// A text cell starting with one of these is run as a formula by Excel / Sheets (CSV injection), so it gets a leading '.
const FORMULA_START = /^[=+\-@\t\r]/;

function formatCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value); // numbers are never prefixed
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Builds CSV text: a header row, then one line per row.
 * Fields with a comma, quote, CR or LF are quoted (inner quotes doubled); null/undefined become empty;
 * text starting with = + - @ tab or CR gets a leading ' so spreadsheets do not run it as a formula.
 * @param {{ header: string, value: (row: any) => any }[]} columns in output order
 * @param {any[]} rows
 * @returns {string} UTF-8 BOM + CRLF-separated lines (ending with CRLF)
 */
export function toCsv(columns, rows = []) {
  const lines = [columns.map((column) => formatCell(column.header))];
  for (const row of rows) lines.push(columns.map((column) => formatCell(column.value(row))));
  return BOM + lines.map((cells) => cells.join(',')).join(EOL) + EOL;
}

/**
 * Sends CSV text as a download: 200, text/csv; charset=utf-8, Content-Disposition attachment, Cache-Control no-store.
 * @param {import('express').Response} res
 * @param {string} fileName e.g. "schedule-activity-2026-11-13.csv" (quotes and line breaks are removed)
 * @param {string} csv text from toCsv()
 */
export function sendCsv(res, fileName, csv) {
  const safeName = String(fileName).replace(/["\r\n\\]/g, '');
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safeName}"`,
    'Cache-Control': 'no-store',
  });
  res.status(200).send(csv);
}
