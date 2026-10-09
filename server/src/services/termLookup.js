import Term from '../models/Term.js';

// Term lookups used by the preferences feature (REQ-057). The Term model is owned by REQ-016/017.

export const findTermById = (id) => Term.findById(id).lean();

// The term currently being advised: the one whose advising deadline is the nearest still ahead.
export const findOpenAdvisingTerm = (now = new Date()) =>
  Term.findOne({ advisingDeadline: { $gt: now } })
    .sort({ advisingDeadline: 1 })
    .lean();

export const findLatestTerm = () => Term.findOne().sort({ termStart: -1 }).lean();
