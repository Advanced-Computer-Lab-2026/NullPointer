import FinancialRecord from '../models/FinancialRecord.js';
import Student from '../models/Student.js';
import { FINANCIAL_RECORD_STATUS, SETTLEMENT_OPTIONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
// The history populates request -> term, so both models must be registered even though they are not used by name.
import '../models/ExtraHoursRequest.js';
import '../models/Term.js';

// REQ-097: an advising student views their extra-hours payment and deferred-charge history. REQ-094: they view a
// payment receipt or a deferred-payment confirmation (downloaded as a PDF by receiptPdf.service.js). Owner: Omar Ahmed.
// (REQ-088, viewing an approved request, is covered by Eslam's student view with the Decision filter on Approved.)

// Finds the Student profile of the logged-in user.
const findStudent = async (userId) => {
  const student = await Student.findOne({ user: userId }).select('_id').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
};

// One history row as the student sees it: what happened, how much, which reference, and which request (term and
// course codes) it was for.
const toHistoryItem = (record) => ({
  _id: record._id,
  createdAt: record.createdAt,
  option: record.option,
  method: record.method,
  amount: record.amount,
  status: record.status,
  transactionRef: record.transactionRef,
  deferredChargeRef: record.deferredChargeRef,
  installment: record.installment?.label
    ? { label: record.installment.label, dueDate: record.installment.dueDate }
    : null,
  paidAt: record.paidAt,
  failureReason: record.failureReason ?? null, // REQ-093: why a card payment failed
  reversal: record.reversal ? { at: record.reversal.at, reason: record.reversal.reason } : null,
  request: record.request
    ? {
        _id: record.request._id,
        courseCodes: (record.request.courses ?? []).map((course) => course.courseCode),
        // each course with its catalogue name (null when not loaded), for "CSEN 701 Embedded Systems"
        courses: (record.request.courses ?? []).map((course) => ({
          courseCode: course.courseCode,
          courseName: course.course?.name ?? null,
        })),
        term: record.request.term
          ? { academicYear: record.request.term.academicYear, season: record.request.term.season }
          : null,
      }
    : null,
});

// GET /api/my-extra-hours/history: one page of the student's payment and deferred-charge records, newest first.
export const listMyPaymentHistory = async (userId, { page, limit }) => {
  const student = await findStudent(userId);
  const { items, meta } = await paginate(
    FinancialRecord,
    { student: student._id },
    {
      page,
      limit,
      sort: { createdAt: -1 },
      populate: {
        path: 'request',
        select: 'term courses.courseCode courses.course',
        populate: [
          { path: 'term', select: 'academicYear season' },
          { path: 'courses.course', select: 'name' },
        ],
      },
    },
  );
  return { items: items.map(toHistoryItem), meta };
};

// REQ-094: the two documents a student can view and download. A paid record gives a payment receipt; a deferred record
// gives a deferred-payment confirmation, which is never called a receipt. Failed and cancelled card attempts have no
// document. REQ-102: a refunded payment keeps its receipt and a cancelled deferred charge keeps its confirmation, both
// marked with the reversal (when and why), because the payment or the deferral really happened.
export const DOCUMENT_KINDS = Object.freeze({
  RECEIPT: 'payment_receipt',
  DEFERRAL: 'deferred_payment_confirmation',
});
const DOCUMENT_FILTER = {
  $or: [
    {
      status: {
        $in: [
          FINANCIAL_RECORD_STATUS.PAID,
          FINANCIAL_RECORD_STATUS.DEFERRED,
          FINANCIAL_RECORD_STATUS.REFUNDED,
        ],
      },
    },
    // a cancelled deferred charge (REQ-102); a cancelled card attempt (REQ-093) has option pay_now and no document
    { status: FINANCIAL_RECORD_STATUS.CANCELLED, option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT },
  ],
};

// One record as its document: who, which request (term, courses, hours), how much, and then either the payment
// (method, transaction reference, paid on) or the deferral (installment, amount due, confirmation date).
const toDocument = (record, student) => {
  const paid = record.option !== SETTLEMENT_OPTIONS.NEXT_INSTALLMENT;
  const request = record.request;
  return {
    id: record._id,
    kind: paid ? DOCUMENT_KINDS.RECEIPT : DOCUMENT_KINDS.DEFERRAL,
    title: paid ? 'Payment receipt' : 'Deferred-payment confirmation',
    status: record.status,
    option: record.option,
    amount: record.amount,
    student: { fullName: student.user?.fullName ?? null, studentId: student.studentId ?? null },
    request: request
      ? {
          id: request._id,
          term: request.term
            ? { academicYear: request.term.academicYear, season: request.term.season }
            : null,
          courses: (request.courses ?? []).map((course) => ({
            courseCode: course.courseCode,
            courseName: course.course?.name ?? null,
            hours: course.hours,
            isRepeat: Boolean(course.isRepeat),
            subtotal: course.subtotal,
          })),
          totalHours: request.totalHours ?? null,
        }
      : null,
    payment: paid
      ? {
          method: record.method,
          transactionRef: record.transactionRef,
          paidAt: record.paidAt ?? record.createdAt,
        }
      : null,
    deferral: paid
      ? null
      : {
          deferredChargeRef: record.deferredChargeRef,
          installment: {
            label: record.installment?.label ?? null,
            dueDate: record.installment?.dueDate ?? null,
          },
          amountDue: record.amount,
          confirmedAt: record.createdAt,
        },
    // REQ-102: when a payment was refunded to the wallet or a deferred charge was cancelled, and why
    reversal: record.reversal ? { at: record.reversal.at, reason: record.reversal.reason } : null,
  };
};

// GET /api/my-extra-hours/records/:id (REQ-094): the payment receipt or deferred-payment confirmation of one of the
// student's records. Another student's record, or one without a document (a failed or cancelled card attempt), is 404.
export const getMyRecordDocument = async (userId, recordId) => {
  const student = await Student.findOne({ user: userId })
    .select('_id studentId user')
    .populate({ path: 'user', select: 'fullName' })
    .lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  const record = await FinancialRecord.findOne({
    _id: recordId,
    student: student._id,
    ...DOCUMENT_FILTER,
  })
    .populate({
      path: 'request',
      select: 'term courses totalHours',
      populate: [
        { path: 'term', select: 'academicYear season' },
        { path: 'courses.course', select: 'name' },
      ],
    })
    .lean();
  if (!record) {
    throw ApiError.notFound(
      'No payment receipt or deferred-payment confirmation was found for this record',
    );
  }
  return toDocument(record, student);
};
