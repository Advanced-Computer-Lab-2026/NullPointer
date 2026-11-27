import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as myExtraHoursService from '../services/myExtraHours.service.js';
import * as settlementService from '../services/settlement.service.js';
import * as paymentService from '../services/payment.service.js';
import * as reversalService from '../services/settlementReversal.service.js';
import { buildReceiptPdf, receiptFileName } from '../services/receiptPdf.service.js';

// GET /api/my-extra-hours/history: the student's payment and deferred-charge records, one page at a time (REQ-097).
export const listMyPaymentHistory = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const data = await myExtraHoursService.listMyPaymentHistory(req.user._id, { page, limit });
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/requests: the student's approved requests and where each settlement stands (REQ-090).
export const listMyApprovedRequests = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const data = await settlementService.listMyApprovedRequests(req.user._id, { page, limit });
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/requests/:id: one approved request with its settlement (REQ-090, 092).
export const getMySettlement = asyncHandler(async (req, res) => {
  const data = await settlementService.getMySettlement(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// PUT /api/my-extra-hours/requests/:id/option: saves pay now or next installment (REQ-090).
export const chooseOption = asyncHandler(async (req, res) => {
  const data = await settlementService.chooseOption(req.user._id, req.params.id, req.body);
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/defer: confirms the next installment (REQ-092).
export const confirmDeferral = asyncHandler(async (req, res) => {
  const data = await settlementService.confirmDeferral(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/pay/wallet: pays the whole amount from the wallet (REQ-091).
export const payWithWallet = asyncHandler(async (req, res) => {
  const data = await paymentService.payWithWallet(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/pay/card: opens a Stripe Checkout page and returns its link (REQ-091).
export const startCardPayment = asyncHandler(async (req, res) => {
  const data = await paymentService.startCardPayment(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/pay/card/confirm: records the card payment once Stripe says it is paid
// (REQ-091).
export const confirmCardPayment = asyncHandler(async (req, res) => {
  const data = await paymentService.confirmCardPayment(req.user._id, req.params.id, req.body);
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/pay/card/cancel: records a card payment the student left without paying
// (REQ-093).
export const recordUnfinishedCardPayment = asyncHandler(async (req, res) => {
  const data = await paymentService.recordUnfinishedCardPayment(
    req.user._id,
    req.params.id,
    req.body,
  );
  res.json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/cancellation: asks to cancel a paid or deferred request (REQ-102).
export const requestCancellation = asyncHandler(async (req, res) => {
  const data = await reversalService.requestCancellation(req.user._id, req.params.id, req.body);
  res.status(201).json({ success: true, data });
});

// POST /api/my-extra-hours/requests/:id/cancellation/withdraw: withdraws the pending cancellation request (REQ-102).
export const withdrawCancellation = asyncHandler(async (req, res) => {
  const data = await reversalService.withdrawCancellation(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/records/:id: a payment receipt or deferred-payment confirmation (REQ-094).
export const getMyRecordDocument = asyncHandler(async (req, res) => {
  const data = await myExtraHoursService.getMyRecordDocument(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/records/:id/pdf: the same document as a PDF file (REQ-094).
export const downloadMyRecordPdf = asyncHandler(async (req, res) => {
  const document = await myExtraHoursService.getMyRecordDocument(req.user._id, req.params.id);
  const pdf = await buildReceiptPdf(document);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${receiptFileName(document)}"`,
    'Content-Length': pdf.length,
  });
  res.send(pdf);
});
