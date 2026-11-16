import GraduationPlan from '../models/GraduationPlan.js';
import Student from '../models/Student.js';
import { GRADUATION_PLAN_STATUS } from '../config/constants.js';

// What the student sees: the accepted plan only, without the history or any other internal field.
export function presentMyPlan(plan) {
  return {
    id: String(plan._id),
    advisor: plan.advisor?.fullName ?? null,
    submittedAt: plan.submittedAt ?? null,
    acceptedAt: plan.decidedAt ?? null,
    acceptedBy: plan.decidedBy?.fullName ?? null,
    note: plan.responseNote || '',
    exitExamCourse: plan.exitExamRequest?.courseCode ?? null,
    terms: [...(plan.terms ?? [])]
      .sort((a, b) => a.order - b.order)
      .map(({ order, season, semester, courseCodes, creditHours }) => ({ order, season, semester, courseCodes, creditHours })),
  };
}

// REQ-114: the plan becomes visible to the student only after the Coordinator accepted it. A draft or a submitted plan is
// never returned. When a student has several accepted plans, the latest acceptance is shown. Null when there is none.
export async function getMyAcceptedPlan(viewer) {
  const student = await Student.findOne({ user: viewer._id }, '_id').lean();
  if (!student) return null;
  const plan = await GraduationPlan.findOne({ student: student._id, status: GRADUATION_PLAN_STATUS.ACCEPTED })
    .sort({ decidedAt: -1, _id: -1 })
    .populate([
      { path: 'advisor', select: 'fullName' },
      { path: 'decidedBy', select: 'fullName' },
      { path: 'exitExamRequest', select: 'courseCode' },
    ])
    .lean();
  return plan ? presentMyPlan(plan) : null;
}
