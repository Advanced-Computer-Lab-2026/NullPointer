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

// REQ-102: POST /api/my-extra-hours/requests/:id/cancellation { reason } -> the request, with its pending
// cancellation request (the Coordinator or Administrator decides)
export const requestCancellation = (id, reason) =>
  http.post(`/my-extra-hours/requests/${id}/cancellation`, { reason }).then((res) => res.data.data);

// REQ-102: POST /api/my-extra-hours/requests/:id/cancellation/withdraw -> the request, its cancellation withdrawn
export const withdrawCancellation = (id) =>
  http
    .post(`/my-extra-hours/requests/${id}/cancellation/withdraw`, {})
    .then((res) => res.data.data);

// REQ-094: GET /api/my-extra-hours/records/:id -> a payment receipt (kind 'payment_receipt') or a deferred-payment
// confirmation (kind 'deferred_payment_confirmation') of one of the student's records
export const getMyRecordDocument = (recordId) =>
  http.get(`/my-extra-hours/records/${recordId}`).then((res) => res.data.data);

// The file name the server gives the PDF in Content-Disposition, e.g. "receipt-WAL-3F9A1C2B7D4E.pdf". The server
// (receiptPdf.service.js receiptFileName) is the only place that builds it; `fallback` is used if the header is missing.
export const fileNameFromDisposition = (header, fallback) => {
  const match = /filename="?([^";]+)"?/i.exec(header ?? '');
  return match ? match[1] : fallback;
};

// REQ-094: GET /api/my-extra-hours/records/:id/pdf -> saves the receipt or confirmation as a PDF in the browser
export async function downloadMyRecordPdf(doc) {
  let response;
  try {
    response = await http.get(`/my-extra-hours/records/${doc.id}/pdf`, { responseType: 'blob' });
  } catch (error) {
    // An error body arrives as a Blob too: turn it back into JSON so getErrorMessage can read it.
    if (error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // keep the original error
      }
    }
    throw error;
  }
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileNameFromDisposition(
    response.headers?.['content-disposition'],
    doc.kind === 'payment_receipt' ? 'receipt.pdf' : 'deferred-payment-confirmation.pdf',
  );
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
