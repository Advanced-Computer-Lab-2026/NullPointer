import mongoose from 'mongoose';
import GraduationPlan from '../models/GraduationPlan.js';
import { ApiError } from '../utils/ApiError.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { PLAN_NOT_FOUND, idOf } from './graduationPlan.service.js';

// REQ-105 (Advisor): delete a graduation plan that the viewer created while it is still a draft. A submitted plan
// cannot be deleted. Nothing else is touched (not the exit exam request, no other collection).

const NOT_DELETABLE = 'A submitted plan cannot be deleted';

export async function deleteGraduationPlan(viewer, planId) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can delete a graduation plan');
  }
  if (!mongoose.isValidObjectId(planId)) throw ApiError.notFound(PLAN_NOT_FOUND);

  // A draft is private to its creator: another advisor gets the same "not found" as for a missing plan.
  const plan = await GraduationPlan.findById(planId).lean();
  if (!plan || idOf(plan.advisor) !== idOf(viewer._id)) throw ApiError.notFound(PLAN_NOT_FOUND);

  if (plan.status !== GRADUATION_PLAN_STATUS.DRAFT) throw ApiError.conflict(NOT_DELETABLE);

  // The status is part of the filter: if the plan was submitted a moment ago, nothing is deleted.
  const deleted = await GraduationPlan.findOneAndDelete({
    _id: plan._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  });
  if (!deleted) throw ApiError.conflict(NOT_DELETABLE);
}
