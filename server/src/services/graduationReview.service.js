import GraduationPlan from '../models/GraduationPlan.js';
import { ROLES, GRADUATION_PLAN_STATUS } from '../config/constants.js';
import { paginate } from '../utils/pagination.js';
import { ApiError } from '../utils/ApiError.js';

export async function listGraduationReviews(viewer, { page, limit, status }) {
  const filter = {};

  if (viewer.role === ROLES.COORDINATOR) {
    if (status === GRADUATION_PLAN_STATUS.DRAFT) {
      return { items: [], meta: { page: 1, limit, total: 0, pages: 0 } };
    }
    if (status) {
      filter.status = status;
    } else {
      filter.status = { $ne: GRADUATION_PLAN_STATUS.DRAFT };
    }
  } else if (viewer.role === ROLES.ADVISOR) {
    filter.advisor = viewer._id; // viewer._id is the correct User ObjectId
    if (status) filter.status = status;
  } else {
    throw ApiError.forbidden('Only advisors and coordinators can view graduation plans');
  }

  return paginate(GraduationPlan, filter, {
    page,
    limit,
    sort: { updatedAt: -1 },
    populate: [
      { path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } },
      { path: 'advisor', select: 'fullName' } // Flat populate since it refs User
    ],
  });
}

export async function getGraduationReview(viewer, planId) {
  const plan = await GraduationPlan.findById(planId)
    .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } })
    .populate({ path: 'advisor', select: 'fullName' })
    .lean();

  if (!plan) throw ApiError.notFound('Graduation plan not found');

  if (viewer.role === ROLES.COORDINATOR && plan.status === GRADUATION_PLAN_STATUS.DRAFT) {
    throw ApiError.notFound('Graduation plan not found'); 
  }
  
  if (viewer.role === ROLES.ADVISOR && String(plan.advisor._id) !== String(viewer._id)) {
    throw ApiError.notFound('Graduation plan not found');
  }
  
  if (viewer.role !== ROLES.COORDINATOR && viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Access denied');
  }

  return plan;
}