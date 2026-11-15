import http from './http';

// Extra-hours financial records (REQ-098, REQ-099, REQ-100), served at /api/financial-records. Coordinator and Administrator.

// GET -> { items, meta: { page, limit, total, pages } }. params: q (student ID, request ID, transaction or deferred-charge
// reference), option ('pay_now' | 'next_installment'), status ('paid' | 'deferred' | 'failed' | 'cancelled' | 'refunded'),
// from, to (ISO date-times), page, limit (all optional, they combine)
export const listFinancialRecords = (params = {}) =>
  http.get('/financial-records', { params }).then((res) => res.data.data);
