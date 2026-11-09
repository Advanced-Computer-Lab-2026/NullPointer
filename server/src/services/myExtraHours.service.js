import Course from '../models/Course.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import FinancialRecord from '../models/FinancialRecord.js';
import Student from '../models/Student.js';
import { EXTRA_HOURS_DECISION } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';

// REQ-088: an advising student views their own Coordinator-approved extra-hours requests.
// REQ-097: and their payment and deferred-charge history. Owner: Omar Ahmed.

// Finds the Student profile of the logged-in user.
const findStudent = async (userId) => {
  const student = await Student.findOne({ user: userId }).select('_id').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
};

// Only approved requests are shown to the student (pending, rejected and withdrawn ones are not).
const approvedFilter = (studentId) => ({
  student: studentId,
  status: EXTRA_HOURS_DECISION.APPROVED,
});

// The fields the student is allowed to see, with the term in readable form.
const toSummary = (request) => ({
  _id: request._id,
  term: request.term
    ? {
        _id: request.term._id,
        academicYear: request.term.academicYear,
        season: request.term.season,
      }
    : null,
  totalHours: request.totalHours,
  totalCost: request.totalCost,
  decidedAt: request.decidedAt,
  settlementStatus: request.settlement?.status ?? null,
});

// GET /api/my-extra-hours: one page of the student's approved requests, newest first.
export const listMyApprovedRequests = async (userId, { page, limit }) => {
  const student = await findStudent(userId);
  const { items, meta } = await paginate(ExtraHoursRequest, approvedFilter(student._id), {
    page,
    limit,
    sort: { decidedAt: -1, createdAt: -1 },
    select: 'term totalHours totalCost decidedAt settlement',
    populate: { path: 'term', select: 'academicYear season' },
  });
  return { items: items.map(toSummary), meta };
};

// GET /api/my-extra-hours/:id: one approved request with every course, its name, hours, price per hour and subtotal.
export const getMyApprovedRequest = async (userId, requestId) => {
  const student = await findStudent(userId);

  // The id AND the student AND "approved" in one filter: another student's request, or one that is not approved,
  // is simply not found (404), so the reply never reveals that it exists.
  const request = await ExtraHoursRequest.findOne({
    _id: requestId,
    ...approvedFilter(student._id),
  })
    .populate({ path: 'term', select: 'academicYear season' })
    .lean();
  if (!request) throw ApiError.notFound('Extra-hours request not found');

  // The request stores only course codes, so look up the names in one query.
  const codes = request.courses.map((course) => course.courseCode);
  const catalogue = await Course.find({ code: { $in: codes } })
    .select('code name')
    .lean();
  const nameByCode = new Map(catalogue.map((course) => [course.code, course.name]));

  return {
    ...toSummary(request),
    responseNote: request.responseNote,
    courses: request.courses.map((course) => ({
      courseCode: course.courseCode,
      courseName: nameByCode.get(course.courseCode) ?? '',
      hours: course.hours,
      isRepeat: course.isRepeat,
      rate: course.rate,
      subtotal: course.subtotal,
    })),
  };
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
