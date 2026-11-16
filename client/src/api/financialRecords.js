import http from './http';

// Extra-hours financial records (REQ-098, REQ-099, REQ-100), served at /api/financial-records. Coordinator and Administrator.

// GET -> { items, meta: { page, limit, total, pages } }. params: q (student ID, request ID, transaction or deferred-charge
// reference), option ('pay_now' | 'next_installment'), status ('paid' | 'deferred' | 'failed' | 'cancelled' | 'refunded'),
// from, to (ISO date-times), page, limit (all optional, they combine)
export const listFinancialRecords = (params = {}) =>
  http.get('/financial-records', { params }).then((res) => res.data.data);

// GET /financial-records/:id -> the record with its student, request (courses and term), reversal and the other
// attempts for the same request (REQ-101). 404 "Financial record not found".
export const getFinancialRecord = (id) =>
  http.get(`/financial-records/${id}`).then((res) => res.data.data.record);

// GET /financial-records/export -> CSV of every record matching the filters (REQ-127). params: the same filters as the
// list (q, option, status, from, to) without page or limit. Resolves with { blob, fileName }.
export async function exportFinancialRecords(params = {}) {
  try {
    const res = await http.get('/financial-records/export', { params, responseType: 'blob' });
    const header = res.headers['content-disposition'] ?? '';
    const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? 'financial-records.csv';
    return { blob: res.data, fileName };
  } catch (error) {
    // With responseType 'blob' an error message from the server also arrives as a Blob.
    // Turn it back into JSON so getErrorMessage() can show the server's message.
    if (error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // not JSON: keep the original error
      }
    }
    throw error;
  }
}
