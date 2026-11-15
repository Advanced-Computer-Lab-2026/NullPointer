import GraduationPlan from '../models/GraduationPlan.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta, paginate } from '../utils/pagination.js';

const PLAN_POPULATE = [
  { path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName email' } },
  { path: 'advisor', select: 'fullName email' },
];

// The details page also names who made each history entry.
const DETAILS_POPULATE = [...PLAN_POPULATE, { path: 'history.by', select: 'fullName' }];

// REQ-110: submitted and accepted plans only. A draft is never shown here (it belongs to its advisor's draft pages).
// A Coordinator sees every plan; an Advisor sees only their own.
export async function listGraduationReviews(viewer, { page = 1, limit = 20, status } = {}) {
  if (viewer.role !== ROLES.COORDINATOR && viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('You do not have permission to view graduation plans');
  }
  if (status === GRADUATION_PLAN_STATUS.DRAFT) {
    return { items: [], meta: buildMeta({ page, limit, total: 0 }) };
  }
  const filter = { status: status || { $ne: GRADUATION_PLAN_STATUS.DRAFT } };
  if (viewer.role === ROLES.ADVISOR) filter.advisor = viewer._id;
  return paginate(GraduationPlan, filter, { page, limit, sort: { updatedAt: -1 }, populate: PLAN_POPULATE });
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