import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import { signToken } from '../src/utils/jwt.js';
import {
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
} from '../src/config/constants.js';
import { buildReceiptPdf, receiptFileName } from '../src/services/receiptPdf.service.js';

// REQ-094: an advising student views and downloads a payment receipt or a deferred-payment confirmation.
// The models are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/FinancialRecord.js', () => ({ default: { findOne: vi.fn() } }));

const BASE = '/api/my-extra-hours/records';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const REQUEST_ID = id(0x701);
const PAID_ID = id(0x801);
const DEFERRED_ID = id(0x802);

// A query chain: every builder method returns the chain, and lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  ['select', 'sort', 'populate'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.lean = vi.fn(async () => value);
  return query;
};

const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};
const asStudent = () => loginAs(ROLES.ADVISING_STUDENT);

const populatedRequest = {
  _id: REQUEST_ID,
  term: { academicYear: '2026/2027', season: 'Winter' },
  courses: [
    {
      course: { name: 'Humanities II' },
      courseCode: 'HUMA 201',
      hours: 2,
      isRepeat: false,
      rate: 800,
      subtotal: 1600,
    },
    { courseCode: 'CSEN 601', hours: 1, isRepeat: true, rate: 800, subtotal: 800 },
  ],
  totalHours: 3,
};

const paidRecord = () => ({
  _id: PAID_ID,
  student: STUDENT_ID,
  request: populatedRequest,
  option: SETTLEMENT_OPTIONS.PAY_NOW,
  method: PAYMENT_METHODS.WALLET,
  amount: 2400,
  status: FINANCIAL_RECORD_STATUS.PAID,
  transactionRef: 'WAL-3F9A1C2B7D4E',
  deferredChargeRef: null,
  installment: { label: null, dueDate: null },
  paidAt: new Date('2026-11-13T18:00:00Z'),
  createdAt: new Date('2026-11-13T18:00:00Z'),
});

const deferredRecord = () => ({
  _id: DEFERRED_ID,
  student: STUDENT_ID,
  request: populatedRequest,
  option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
  method: null,
  amount: 2400,
  status: FINANCIAL_RECORD_STATUS.DEFERRED,
  transactionRef: null,
  deferredChargeRef: 'DEF-0A1B2C3D4E5F',
  installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
  paidAt: null,
  createdAt: new Date('2026-11-10T09:30:00Z'),
});

// Collects a binary (PDF) response body as a Buffer.
const binary = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(
    chain({ _id: STUDENT_ID, studentId: '52-1234', user: { fullName: 'Tarek Wael' } }),
  );
});

describe('GET /api/my-extra-hours/records/:id (REQ-094)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(`${BASE}/${PAID_ID}`);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', loginAs(role));
      expect(res.status).toBe(403);
      expect(FinancialRecord.findOne).not.toHaveBeenCalled();
    },
  );

  it('answers 400 for an id that is not a record id', async () => {
    const res = await request(app).get(`${BASE}/not-an-id`).set('Authorization', asStudent());
    expect(res.status).toBe(400);
    expect(FinancialRecord.findOne).not.toHaveBeenCalled();
  });

  it('answers 404 when the user has no student profile', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());
    expect(res.status).toBe(404);
  });

  it('gives a payment receipt with the payment method and transaction reference', async () => {
    FinancialRecord.findOne.mockReturnValue(chain(paidRecord()));
    const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const doc = res.body.data;
    expect(doc).toMatchObject({
      kind: 'payment_receipt',
      title: 'Payment receipt',
      status: 'paid',
      amount: 2400,
      student: { fullName: 'Tarek Wael', studentId: '52-1234' },
      payment: {
        method: 'wallet',
        transactionRef: 'WAL-3F9A1C2B7D4E',
        paidAt: '2026-11-13T18:00:00.000Z',
      },
      deferral: null,
    });
    expect(doc.request).toMatchObject({
      term: { academicYear: '2026/2027', season: 'Winter' },
      totalHours: 3,
      courses: [
        // the course name from the catalogue, or null when it was not loaded
        {
          courseCode: 'HUMA 201',
          courseName: 'Humanities II',
          hours: 2,
          isRepeat: false,
          subtotal: 1600,
        },
        { courseCode: 'CSEN 601', courseName: null, hours: 1, isRepeat: true, subtotal: 800 },
      ],
    });
  });

  it("looks only among the student's own paid, deferred, refunded and cancelled deferred records", async () => {
    FinancialRecord.findOne.mockReturnValue(chain(paidRecord()));
    await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());
    expect(FinancialRecord.findOne).toHaveBeenCalledWith({
      _id: String(PAID_ID),
      student: STUDENT_ID,
      $or: [
        { status: { $in: ['paid', 'deferred', 'refunded'] } },
        { status: 'cancelled', option: 'next_installment' },
      ],
    });
  });

  // REQ-102: the receipt of a refunded payment stays, marked with the refund
  it('keeps the receipt of a refunded payment, with when and why it was refunded', async () => {
    FinancialRecord.findOne.mockReturnValue(
      chain({
        ...paidRecord(),
        status: FINANCIAL_RECORD_STATUS.REFUNDED,
        reversal: { at: new Date('2026-11-20T10:00:00Z'), reason: 'Course dropped' },
      }),
    );
    const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      kind: 'payment_receipt',
      status: 'refunded',
      payment: { transactionRef: 'WAL-3F9A1C2B7D4E' },
      reversal: { at: '2026-11-20T10:00:00.000Z', reason: 'Course dropped' },
    });
  });

  it('keeps the confirmation of a cancelled deferred charge, never as a receipt', async () => {
    FinancialRecord.findOne.mockReturnValue(
      chain({
        ...deferredRecord(),
        status: FINANCIAL_RECORD_STATUS.CANCELLED,
        reversal: { at: new Date('2026-11-20T10:00:00Z'), reason: 'Request cancelled' },
      }),
    );
    const res = await request(app).get(`${BASE}/${DEFERRED_ID}`).set('Authorization', asStudent());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      kind: 'deferred_payment_confirmation',
      status: 'cancelled',
      payment: null,
      reversal: { reason: 'Request cancelled' },
    });
  });

  it('gives a deferred-payment confirmation with the installment, amount due and confirmation date', async () => {
    FinancialRecord.findOne.mockReturnValue(chain(deferredRecord()));
    const res = await request(app).get(`${BASE}/${DEFERRED_ID}`).set('Authorization', asStudent());

    expect(res.status).toBe(200);
    const doc = res.body.data;
    expect(doc).toMatchObject({
      kind: 'deferred_payment_confirmation',
      title: 'Deferred-payment confirmation',
      status: 'deferred',
      payment: null,
      deferral: {
        deferredChargeRef: 'DEF-0A1B2C3D4E5F',
        installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
        amountDue: 2400,
        confirmedAt: '2026-11-10T09:30:00.000Z',
      },
    });
    expect(doc.title).not.toMatch(/receipt/i);
  });

  it("answers 404 for a record without a document or another student's record", async () => {
    FinancialRecord.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());
    expect(res.status).toBe(404);
    expect(res.body.message).toBe(
      'No payment receipt or deferred-payment confirmation was found for this record',
    );
  });

  it('still answers when the request was deleted', async () => {
    FinancialRecord.findOne.mockReturnValue(chain({ ...paidRecord(), request: null }));
    const res = await request(app).get(`${BASE}/${PAID_ID}`).set('Authorization', asStudent());
    expect(res.status).toBe(200);
    expect(res.body.data.request).toBeNull();
  });
});

describe('GET /api/my-extra-hours/records/:id/pdf (REQ-094)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(`${BASE}/${PAID_ID}/pdf`);
    expect(res.status).toBe(401);
  });

  it('refuses an advisor', async () => {
    const res = await request(app)
      .get(`${BASE}/${PAID_ID}/pdf`)
      .set('Authorization', loginAs(ROLES.ADVISOR));
    expect(res.status).toBe(403);
  });

  it('downloads a payment receipt as a PDF named after the transaction reference', async () => {
    FinancialRecord.findOne.mockReturnValue(chain(paidRecord()));
    const res = await request(app)
      .get(`${BASE}/${PAID_ID}/pdf`)
      .set('Authorization', asStudent())
      .buffer(true)
      .parse(binary);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="receipt-WAL-3F9A1C2B7D4E.pdf"',
    );
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('downloads a deferred-payment confirmation under its own name', async () => {
    FinancialRecord.findOne.mockReturnValue(chain(deferredRecord()));
    const res = await request(app)
      .get(`${BASE}/${DEFERRED_ID}/pdf`)
      .set('Authorization', asStudent())
      .buffer(true)
      .parse(binary);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="deferred-payment-confirmation-DEF-0A1B2C3D4E5F.pdf"',
    );
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('answers 404 as JSON when there is no document', async () => {
    FinancialRecord.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(`${BASE}/${PAID_ID}/pdf`).set('Authorization', asStudent());
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('REQ-094 receipt PDF', () => {
  const receipt = {
    id: String(PAID_ID),
    kind: 'payment_receipt',
    title: 'Payment receipt',
    amount: 2400,
    student: { fullName: 'Tarek Wael', studentId: '52-1234' },
    request: {
      term: { academicYear: '2026/2027', season: 'Winter' },
      courses: [{ courseCode: 'HUMA 201', hours: 3, isRepeat: false, subtotal: 2400 }],
      totalHours: 3,
    },
    payment: { method: 'gateway', transactionRef: 'pi_3Abc/123', paidAt: new Date() },
    deferral: null,
  };

  it('keeps only safe characters in the file name', () => {
    expect(receiptFileName(receipt)).toBe('receipt-pi_3Abc-123.pdf');
  });

  it('falls back to the record id when there is no reference', () => {
    expect(receiptFileName({ ...receipt, payment: { transactionRef: null } })).toBe(
      `receipt-${PAID_ID}.pdf`,
    );
  });

  it('renders a receipt and a confirmation without a request', async () => {
    const first = await buildReceiptPdf(receipt);
    expect(first.subarray(0, 5).toString()).toBe('%PDF-');
    const second = await buildReceiptPdf({
      ...receipt,
      kind: 'deferred_payment_confirmation',
      title: 'Deferred-payment confirmation',
      request: null,
      payment: null,
      deferral: {
        deferredChargeRef: 'DEF-1',
        installment: { label: 'Spring 2027 installment', dueDate: new Date() },
        amountDue: 2400,
        confirmedAt: new Date(),
      },
    });
    expect(second.subarray(0, 5).toString()).toBe('%PDF-');
  });

  // The PDF text is compressed, so the test records every string written to the page instead.
  const writtenText = async (document) => {
    const spy = vi.spyOn(PDFDocument.prototype, 'text');
    try {
      await buildReceiptPdf(document);
      return spy.mock.calls.map(([text]) => String(text)).join('\n');
    } finally {
      spy.mockRestore();
    }
  };

  it('prints each course with its name, shortens a long one, and shows the code alone without a name', async () => {
    const text = await writtenText({
      ...receipt,
      request: {
        ...receipt.request,
        courses: [
          { courseCode: 'HUMA 201', courseName: 'Humanities II', hours: 2, subtotal: 1600 },
          {
            courseCode: 'CSEN 703',
            courseName: 'Introduction to Communication Engineering and Signal Processing Systems',
            hours: 4,
            subtotal: 3200,
          },
          { courseCode: 'CSEN 601', courseName: null, hours: 1, subtotal: 800 },
        ],
      },
    });
    expect(text).toContain('HUMA 201 Humanities II');
    expect(text).toMatch(/^CSEN 703 Introduction to Communication.*\.\.\.$/m);
    expect(text).not.toContain('Signal Processing Systems');
    expect(text).toMatch(/^CSEN 601$/m);
  });

  it('prints the payment method and transaction reference on a receipt', async () => {
    const text = await writtenText(receipt);
    expect(text).toContain('Payment receipt');
    expect(text).toContain('Payment method');
    expect(text).toContain('Card (online)');
    expect(text).toContain('Transaction reference');
    expect(text).toContain('pi_3Abc/123');
    expect(text).toContain('EGP 2,400.00');
    expect(text).not.toMatch(/not a payment receipt/i);
  });

  it('prints the installment, amount due and confirmation date on a confirmation, never as a receipt', async () => {
    const text = await writtenText({
      ...receipt,
      kind: 'deferred_payment_confirmation',
      title: 'Deferred-payment confirmation',
      payment: null,
      deferral: {
        deferredChargeRef: 'DEF-0A1B2C3D4E5F',
        installment: {
          label: 'Spring 2027 installment',
          dueDate: new Date('2027-02-01T00:00:00Z'),
        },
        amountDue: 2400,
        confirmedAt: new Date('2026-11-10T09:30:00Z'),
      },
    });
    expect(text).toContain('Deferred-payment confirmation');
    expect(text).toContain('not a payment receipt');
    expect(text).toContain('Spring 2027 installment');
    expect(text).toContain('1 Feb 2027');
    expect(text).toContain('Amount due');
    expect(text).toContain('EGP 2,400.00');
    expect(text).toContain('Confirmed on');
    expect(text).toContain('10 Nov 2026');
    expect(text).toContain('DEF-0A1B2C3D4E5F');
    expect(text).not.toContain('Payment receipt');
    expect(text).not.toMatch(/Amount paid|Transaction reference|Payment method/);
  });

  // REQ-102: a refunded receipt and a cancelled confirmation say so at the top, with the reason
  it('prints the refund or the cancelled charge, with its reason (REQ-102)', async () => {
    const reversal = { at: new Date('2026-11-20T10:00:00Z'), reason: 'Course dropped' };
    const refunded = await writtenText({ ...receipt, status: 'refunded', reversal });
    expect(refunded).toContain("Refunded: this payment was refunded to the student's wallet");
    expect(refunded).toContain('Reason: Course dropped');
    expect(refunded).toContain('Transaction reference');

    const cancelled = await writtenText({
      ...receipt,
      kind: 'deferred_payment_confirmation',
      title: 'Deferred-payment confirmation',
      status: 'cancelled',
      payment: null,
      deferral: {
        deferredChargeRef: 'DEF-1',
        installment: { label: 'Spring 2027 installment', dueDate: new Date() },
        amountDue: 2400,
        confirmedAt: new Date(),
      },
      reversal: { at: new Date('2026-11-20T10:00:00Z'), reason: '' },
    });
    expect(cancelled).toContain('Cancelled: this deferred charge was removed from the installment');
    expect(cancelled).toContain('Nothing is due');
    expect(cancelled).toContain('not a payment receipt');
    expect(cancelled).not.toContain('Reason:');
    // the "amount below is due" notice of an open deferral is not printed once the charge is cancelled
    expect(cancelled).not.toContain('Nothing has been paid yet');
    expect(cancelled).toContain('Amount (no longer due)');
    expect(cancelled).not.toMatch(/Amount due/);
  });
});
