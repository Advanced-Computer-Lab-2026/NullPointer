import SwapEntry from '../models/SwapEntry.js';
import SwapMatch from '../models/SwapMatch.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import Term from '../models/Term.js';
import {
  SWAP_ENTRY_ACTIVE_STATUSES,
  SWAP_ENTRY_STATUS,
  SWAP_MATCH_STATUS,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { getLastSweepAt, runMatching } from './swapMatching.service.js';

// Sprint 3, Smart Swap Marketplace (SM-08): what the Coordinator sees of a term's marketplace.

const key = (id) => String(id);

async function findTerm(termId) {
  const term = await Term.findById(termId).select('academicYear season swapDeadline').lean();
  if (!term) throw ApiError.notFound('Term not found');
  return term;
}

const termView = (term) => ({
  _id: term._id,
  academicYear: term.academicYear,
  season: term.season,
  swapDeadline: term.swapDeadline,
});

// SM-08: per group of the term, how many active entries want to leave it and join it, how many students of it are
// in a pending match, and how many moved out of and into it through completed matches. Only groups with any
// marketplace activity are listed (sorted by major, semester and group). Also the term totals and the last sweep time.
export async function getSwapMarketOverview(termId) {
  const term = await findTerm(termId);
  const [entries, matches] = await Promise.all([
    SwapEntry.find({ term: term._id }).select('status fromTemplate preferences').lean(),
    SwapMatch.find({ term: term._id }).select('status type members').lean(),
  ]);

  const rows = new Map();
  const row = (templateId) => {
    if (!rows.has(key(templateId))) {
      rows.set(key(templateId), {
        templateId,
        wantToLeave: 0,
        wantToJoin: 0,
        inPendingMatch: 0,
        movedOut: 0,
        movedIn: 0,
      });
    }
    return rows.get(key(templateId));
  };

  const active = entries.filter((entry) => SWAP_ENTRY_ACTIVE_STATUSES.includes(entry.status));
  for (const entry of active) {
    row(entry.fromTemplate).wantToLeave += 1;
    for (const preference of entry.preferences) row(preference.template).wantToJoin += 1;
  }
  for (const match of matches) {
    for (const member of match.members) {
      if (match.status === SWAP_MATCH_STATUS.PENDING) row(member.fromTemplate).inPendingMatch += 1;
      if (match.status === SWAP_MATCH_STATUS.COMPLETED) {
        row(member.fromTemplate).movedOut += 1;
        row(member.toTemplate).movedIn += 1;
      }
    }
  }

  const templates = await ScheduleTemplate.find({
    _id: { $in: [...rows.values()].map((r) => r.templateId) },
  })
    .select('major semester groupNumber')
    .lean();
  const templateById = new Map(templates.map((t) => [key(t._id), t]));
  const groups = [...rows.values()]
    .map((r) => {
      const template = templateById.get(key(r.templateId));
      return {
        ...r,
        major: template?.major ?? null,
        semester: template?.semester ?? null,
        groupNumber: template?.groupNumber ?? null,
      };
    })
    .sort(
      (a, b) =>
        String(a.major).localeCompare(String(b.major)) ||
        (a.semester ?? 0) - (b.semester ?? 0) ||
        (a.groupNumber ?? 0) - (b.groupNumber ?? 0),
    );

  const countMatches = (status, type) =>
    matches.filter((m) => m.status === status && (!type || m.type === type)).length;
  const completed = matches.filter((m) => m.status === SWAP_MATCH_STATUS.COMPLETED);
  return {
    term: termView(term),
    totals: {
      searching: entries.filter((e) => e.status === SWAP_ENTRY_STATUS.SEARCHING).length,
      onHold: entries.filter((e) => e.status === SWAP_ENTRY_STATUS.ON_HOLD).length,
      pendingMatches: countMatches(SWAP_MATCH_STATUS.PENDING),
      completedMatches: completed.length,
      completedDirect: countMatches(SWAP_MATCH_STATUS.COMPLETED, 'direct'),
      completedCycles: countMatches(SWAP_MATCH_STATUS.COMPLETED, 'cycle3'),
      studentsMoved: completed.reduce((sum, m) => sum + m.members.length, 0),
      cancelledMatches: countMatches(SWAP_MATCH_STATUS.CANCELLED),
      expiredMatches: countMatches(SWAP_MATCH_STATUS.EXPIRED),
    },
    groups,
    lastSweepAt: getLastSweepAt(),
  };
}

// SM-08: the matches of a term, newest first, filtered by status and type, with each member's student ID and name.
export async function listSwapMatches(termId, { status, type, page, limit }) {
  await findTerm(termId);
  const filter = { term: termId };
  if (status) filter.status = status;
  if (type) filter.type = type;
  const { items, meta } = await paginate(SwapMatch, filter, {
    page,
    limit,
    sort: { createdAt: -1 },
  });

  const studentIds = items.flatMap((match) => match.members.map((member) => member.student));
  const students = await Student.find({ _id: { $in: studentIds } })
    .select('studentId user')
    .lean();
  const users = await User.find({ _id: { $in: students.map((s) => s.user) } })
    .select('fullName')
    .lean();
  const nameByUser = new Map(users.map((u) => [key(u._id), u.fullName]));
  const studentById = new Map(students.map((s) => [key(s._id), s]));

  return {
    items: items.map((match) => ({
      _id: match._id,
      type: match.type,
      status: match.status,
      createdAt: match.createdAt,
      expiresAt: match.expiresAt,
      completedAt: match.completedAt ?? null,
      endedAt: match.endedAt ?? null,
      cancelReason: match.cancelReason || null,
      members: match.members.map((member) => {
        const student = studentById.get(key(member.student));
        return {
          studentId: student?.studentId ?? null,
          fullName: student ? (nameByUser.get(key(student.user)) ?? null) : null,
          fromGroup: member.fromGroup,
          toGroup: member.toGroup,
          rank: member.rank,
          confirmed: member.confirmed,
          autoAccepted: member.autoAccepted,
        };
      }),
    })),
    meta,
  };
}

// SM-08: "Run matching now" for one term. Returns { created, completed, closed }.
export async function runSwapMatchingNow(termId) {
  await findTerm(termId);
  return runMatching(termId);
}
