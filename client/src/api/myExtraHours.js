import http from './http';

// REQ-097: GET /api/my-extra-hours/history?page=&limit= -> { items, meta }
// The student's payment and deferred-charge records, newest first.
export const listMyPaymentHistory = ({ page = 1, limit = 20 } = {}) =>
  http.get('/my-extra-hours/history', { params: { page, limit } }).then((res) => res.data.data);

// REQ-090: GET /api/my-extra-hours/requests?page=&limit= -> { items, meta }
// The student's approved extra-hours requests and where each settlement stands.
export const listMyApprovedRequests = ({ page = 1, limit = 20 } = {}) =>
  http.get('/my-extra-hours/requests', { params: { page, limit } }).then((res) => res.data.data);

// REQ-090, 092: GET /api/my-extra-hours/requests/:id -> one approved request with its settlement,
// the installment a deferral would go to, and the record that settled it.
export const getMySettlement = (id) =>
  http.get(`/my-extra-hours/requests/${id}`).then((res) => res.data.data);

// REQ-090: PUT /api/my-extra-hours/requests/:id/option { option: 'pay_now' | 'next_installment' }
export const chooseSettlementOption = (id, option) =>
  http.put(`/my-extra-hours/requests/${id}/option`, { option }).then((res) => res.data.data);

// REQ-092: POST /api/my-extra-hours/requests/:id/defer -> the request, now deferred to the next installment
export const confirmDeferral = (id) =>
  http.post(`/my-extra-hours/requests/${id}/defer`, {}).then((res) => res.data.data);

// REQ-091: POST /api/my-extra-hours/requests/:id/pay/wallet -> the request, now paid from the wallet
export const payWithWallet = (id) =>
  http.post(`/my-extra-hours/requests/${id}/pay/wallet`, {}).then((res) => res.data.data);

// REQ-091: POST /api/my-extra-hours/requests/:id/pay/card -> { checkoutUrl, sessionId }, Stripe's hosted payment page
export const startCardPayment = (id) =>
  http.post(`/my-extra-hours/requests/${id}/pay/card`, {}).then((res) => res.data.data);

// REQ-091: POST /api/my-extra-hours/requests/:id/pay/card/confirm { sessionId } -> the request, now paid by card
export const confirmCardPayment = (id, sessionId) =>
  http
    .post(`/my-extra-hours/requests/${id}/pay/card/confirm`, { sessionId })
    .then((res) => res.data.data);

// REQ-093: POST /api/my-extra-hours/requests/:id/pay/card/cancel { sessionId } -> the request, with the card payment the
// student left without paying recorded as failed or cancelled (payment.lastAttempt)
export const recordUnfinishedCardPayment = (id, sessionId) =>
  http
    .post(`/my-extra-hours/requests/${id}/pay/card/cancel`, { sessionId })
    .then((res) => res.data.data);
