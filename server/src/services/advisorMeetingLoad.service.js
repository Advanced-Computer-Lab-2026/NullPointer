import { ADVISOR_MEETING_STATUS, ROLES } from '../config/constants.js';
import Advisor from '../models/Advisor.js';
import AdvisorMeeting from '../models/AdvisorMeeting.js';
import User from '../models/User.js';
import { startOfLocalDay, startOfNextLocalDay } from '../utils/localDay.js';
import { buildMeta } from '../utils/pagination.js';

// Advisor office hours: how many meetings each advisor has, for the Coordinator. Reads only.

const { BOOKED, CANCELLED, ATTENDED, NO_SHOW } = ADVISOR_MEETING_STATUS;
const NO_COUNTS = Object.freeze({ upcoming: 0, attended: 0, noShow: 0, cancelled: 0, total: 0 });

const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
const hasStatus = (status) => ({ $eq: ['$status', status] });

// The meetings that start in the chosen Cairo days; everything when no date is given.
const startFilter = ({ from, to }) => {
  if (!from && !to) return {};
  return {
    startAt: {
      ...(from ? { $gte: startOfLocalDay(from) } : {}),
      ...(to ? { $lt: startOfNextLocalDay(to) } : {}),
    },
  };
};

// advisor user id -> counts, for every advisor with a meeting in the range.
async function countByAdvisor(range, now) {
  const rows = await AdvisorMeeting.aggregate([
    { $match: startFilter(range) },
    {
      $group: {
        _id: '$advisor',
        upcoming: countIf({ $and: [hasStatus(BOOKED), { $gte: ['$startAt', now] }] }),
        attended: countIf(hasStatus(ATTENDED)),
        noShow: countIf(hasStatus(NO_SHOW)),
        cancelled: countIf(hasStatus(CANCELLED)),
        total: { $sum: 1 },
      },
    },
  ]);
  return new Map(rows.map(({ _id, ...counts }) => [String(_id), counts]));
}

// Active advisors: in the advising system (Advisor record `active`) with an active advisor account.
async function findActiveAdvisors() {
  const records = await Advisor.find({ status: 'active' })
    .populate({ path: 'user', select: 'fullName email role isActive' })
    .lean();
  return records
    .map((record) => record.user)
    .filter((user) => user?.isActive && user.role === ROLES.ADVISOR);
}

// GET /: every active advisor, plus any other advisor with meetings in the range, by name.
export async function getAdvisorMeetingLoad({ from, to, page, limit }, now = new Date()) {
  const [counts, active] = await Promise.all([
    countByAdvisor({ from, to }, now),
    findActiveAdvisors(),
  ]);

  const listed = new Set(active.map((user) => String(user._id)));
  const otherIds = [...counts.keys()].filter((id) => !listed.has(id));
  const others = otherIds.length
    ? await User.find({ _id: { $in: otherIds } })
        .select('fullName email')
        .lean()
    : [];

  const rows = [...active, ...others]
    .map((user) => ({
      id: String(user._id),
      name: user.fullName,
      email: user.email,
      ...(counts.get(String(user._id)) ?? NO_COUNTS),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return {
    items: rows.slice((page - 1) * limit, page * limit),
    meta: buildMeta({ page, limit, total: rows.length }),
  };
}
