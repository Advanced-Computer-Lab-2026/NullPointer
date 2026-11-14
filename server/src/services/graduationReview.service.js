import GraduationPlan from '../models/GraduationPlan.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta, paginate } from '../utils/pagination.js';

const PLAN_POPULATE = [
  { path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName email' } },
  { path: 'advisor', select: 'fullName email' },
];

// The details page also names who made each history entry.
const DETAILS_POPULATE = [...PLAN_POPULATE, { path: 'history.by', select: 'fullName' }];

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// REQ-112: plans of the students whose student ID contains the text, or of the advisors whose name or GUC email does.
async function searchClause(text) {
  const pattern = new RegExp(escapeRegex(text.trim()), 'i');
  const [students, advisors] = await Promise.all([
    Student.find({ studentId: pattern }).select('_id').lean(),
    User.find({ role: ROLES.ADVISOR, $or: [{ fullName: pattern }, { email: pattern }] })
      .select('_id')
      .lean(),
  ]);
  return {
    $or: [{ student: { $in: students.map((s) => s._id) } }, { advisor: { $in: advisors.map((a) => a._id) } }],
  };
}

// REQ-110, 111, 112: submitted and accepted plans only. A draft is never shown here (it belongs to its advisor's draft pages).
// A Coordinator sees every plan and can filter by status, advisor and submission date and search; an Advisor sees only their own.
export async function listGraduationReviews(
  viewer,
  { page = 1, limit = 20, status, advisor, q, submittedFrom, submittedTo } = {},
) {
  if (viewer.role !== ROLES.COORDINATOR && viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('You do not have permission to view graduation plans');
  }
  if (status === GRADUATION_PLAN_STATUS.DRAFT) {
    return { items: [], meta: buildMeta({ page, limit, total: 0 }) };
  }

  const filter = { status: status || { $ne: GRADUATION_PLAN_STATUS.DRAFT } };
  if (viewer.role === ROLES.ADVISOR) filter.advisor = viewer._id;
  else if (advisor) filter.advisor = advisor;

  if (submittedFrom || submittedTo) {
    filter.submittedAt = {};
    if (submittedFrom) filter.submittedAt.$gte = new Date(submittedFrom);
    if (submittedTo) filter.submittedAt.$lte = new Date(submittedTo);
  }
  if (q?.trim()) Object.assign(filter, await searchClause(q));

  return paginate(GraduationPlan, filter, { page, limit, sort: { updatedAt: -1 }, populate: PLAN_POPULATE });
}

// The advisors who have a submitted or accepted plan, for the Coordinator's advisor filter.
export async function listReviewAdvisors() {
  const ids = await GraduationPlan.distinct('advisor', { status: { $ne: GRADUATION_PLAN_STATUS.DRAFT } });
  return User.find({ _id: { $in: ids } }).select('fullName email').sort({ fullName: 1 }).lean();
}

export async function getGraduationReview(viewer, planId) {
  const plan = await GraduationPlan.findById(planId).populate(DETAILS_POPULATE).lean();
  if (!plan || plan.status === GRADUATION_PLAN_STATUS.DRAFT) {
    throw ApiError.notFound('Graduation plan not found');
  }
  if (viewer.role === ROLES.COORDINATOR) return plan;
  if (viewer.role === ROLES.ADVISOR && String(plan.advisor?._id || plan.advisor) === String(viewer._id)) return plan;
  throw ApiError.notFound('Graduation plan not found'); // another advisor's plan, or any other role
}