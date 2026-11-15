import FinancialRecord from '../models/FinancialRecord.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
// The history populates request -> term, so both models must be registered even though they are not used by name.
import '../models/ExtraHoursRequest.js';
import '../models/Term.js';

// REQ-097: an advising student views their extra-hours payment and deferred-charge history. Owner: Omar Ahmed.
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
        select: 'term courses.courseCode',
        populate: { path: 'term', select: 'academicYear season' },
      },
    },
  );
  return { items: items.map(toHistoryItem), meta };
};
