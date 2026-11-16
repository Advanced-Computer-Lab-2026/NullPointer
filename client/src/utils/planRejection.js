import { GRADUATION_PLAN_STATUS } from './constants';

// REQ-113: the Coordinator's latest rejection of a plan, or null when the plan was never rejected.
// A rejection sends the plan back to draft, and the history has no "rejected" status, so the entry the server appends
// has the status draft, the Coordinator in `by` and the response note. The entries the advisor makes while saving the
// draft ("Plan created", "Plan updated") are also drafts, but their `by` is the advisor who made the plan. The latest
// entry that someone else made is the latest rejection. Returns { note, at } or null.
export function latestRejection(plan) {
  const advisor = plan?.advisor?._id ?? plan?.advisor;
  if (plan?.status !== GRADUATION_PLAN_STATUS.DRAFT || !advisor) return null;
  const history = plan.history ?? [];
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    const by = entry.by?._id ?? entry.by;
    if (entry.status === GRADUATION_PLAN_STATUS.DRAFT && by && String(by) !== String(advisor)) {
      return { note: entry.note ?? '', at: entry.at };
    }
  }
  return null;
}
