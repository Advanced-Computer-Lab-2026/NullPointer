import SwapEntry from '../models/SwapEntry.js';
import SwapMatch from '../models/SwapMatch.js';
import Schedule from '../models/Schedule.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import {
  SCHEDULE_STATUSES,
  SWAP_ENTRY_EVENTS,
  SWAP_ENTRY_STATUS,
  SWAP_MARKET,
  SWAP_MATCH_STATUS,
  SWAP_MATCH_TYPES,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import {
  closeEntry,
  completeMatch,
  expireDueMatches,
  expireTermEntries,
  formatDeadline,
} from './swapMatch.service.js';
import { emailMatchFound } from './swapMarketEmail.service.js';

// Sprint 3, Smart Swap Marketplace (SM-03): finds direct swaps and three-student cycles ("double switches") among the
// searching marketplace entries of a term, and turns them into pending SwapMatch documents.
//
// The graph: one node per searching entry, an edge A -> B when B's current group (template) is one of A's ranked
// preferences, weighted by A's rank for it. A direct swap is A -> B -> A, a cycle3 is A -> B -> C -> A. Longer cycles
// are never formed. Matches are picked greedily: direct swaps first, then the lowest total rank (everyone's rank for
// the group they get), then the oldest entry, so no entry is ever in two matches.

const DIRECT = 0;
const CYCLE = 1;
const CLAIM_LOST = 'swap-entry-claim-lost';
const GROUP_CHANGED =
  'Your group changed since you joined the swap marketplace, so your entry was closed. Join again to keep searching.';

let lastSweepAt = null;
// When the background sweep last ran in this server process (null before the first run).
export const getLastSweepAt = () => lastSweepAt;

// Sorted student ids joined with "-": the identity of a set of students, whatever the order.
export const memberKeyOf = (studentIds) =>
  studentIds
    .map((id) => String(id))
    .sort()
    .join('-');

// The entry's rank for a group (template), or null when the group is not one of its preferences.
function rankFor(entry, templateId) {
  const preference = entry.preferences.find((p) => String(p.template) === String(templateId));
  return preference ? preference.rank : null;
}

// One matched member: the entry, the group it gets (the next member's current group) and its rank for that group.
function memberOf(entry, next) {
  const preference = entry.preferences.find(
    (p) => String(p.template) === String(next.fromTemplate),
  );
  return {
    entry,
    rank: preference.rank,
    autoAccept: Boolean(preference.autoAccept),
    toTemplate: next.fromTemplate,
    toGroup: next.fromGroup,
  };
}

// Builds one candidate from a ring of entries, each moving into the next one's group.
function candidateOf(type, ring) {
  const members = ring.map((entry, index) => memberOf(entry, ring[(index + 1) % ring.length]));
  const oldest = Math.min(...ring.map((entry) => new Date(entry.createdAt ?? 0).getTime()));
  return {
    type: type === DIRECT ? SWAP_MATCH_TYPES.DIRECT : SWAP_MATCH_TYPES.CYCLE3,
    order: type,
    score: members.reduce((sum, member) => sum + member.rank, 0),
    oldest,
    memberKey: memberKeyOf(ring.map((entry) => entry.student)),
    members,
  };
}

// SM-03, pure: picks the matches to create from searching entries. Each entry is
//   { _id, student, fromTemplate, fromGroup, preferences: [{ template, groupNumber, rank, autoAccept }], createdAt }.
// `blockedKeys` holds the memberKeys of matches cancelled or expired earlier in the term (never matched again).
// Returns [{ type, score, memberKey, members: [{ entry, rank, autoAccept, toTemplate, toGroup }] }] in pick order.
export function findSwapMatches(entries, { blockedKeys = new Set() } = {}) {
  const byTemplate = new Map();
  for (const entry of entries) {
    const key = String(entry.fromTemplate);
    if (!byTemplate.has(key)) byTemplate.set(key, []);
    byTemplate.get(key).push(entry);
  }
  // The entries that A could move in with: everyone in A's preferred groups, except A's own student.
  const targetsOf = (a) =>
    a.preferences.flatMap((p) =>
      (byTemplate.get(String(p.template)) ?? []).filter(
        (b) => String(b.student) !== String(a.student),
      ),
    );
  const id = (entry) => String(entry._id);

  const candidates = [];
  for (const a of entries) {
    for (const b of targetsOf(a)) {
      // Direct swap: B wants A's group. Counted once, from the entry with the smaller id.
      if (id(a) < id(b) && rankFor(b, a.fromTemplate) !== null)
        candidates.push(candidateOf(DIRECT, [a, b]));
      // Cycle: A -> B -> C -> A with three different students, counted once from the smallest id.
      for (const c of targetsOf(b)) {
        if (id(c) === id(a) || String(c.student) === String(a.student)) continue;
        if (id(a) > id(b) || id(a) > id(c)) continue;
        if (rankFor(c, a.fromTemplate) === null) continue;
        candidates.push(candidateOf(CYCLE, [a, b, c]));
      }
    }
  }

  candidates.sort(
    (x, y) =>
      x.order - y.order ||
      x.score - y.score ||
      x.oldest - y.oldest ||
      x.memberKey.localeCompare(y.memberKey),
  );

  const used = new Set();
  const picked = [];
  for (const candidate of candidates) {
    if (blockedKeys.has(candidate.memberKey)) continue;
    if (candidate.members.some((member) => used.has(id(member.entry)))) continue;
    candidate.members.forEach((member) => used.add(id(member.entry)));
    const { order: _order, oldest: _oldest, ...match } = candidate;
    picked.push(match);
  }
  return picked;
}

// True once the deadline has passed (a moment exactly at the deadline is still allowed).
const isPast = (deadline, now) => now.getTime() > new Date(deadline).getTime();

// Saves one found match: creates the SwapMatch and puts every member's entry on hold, in one transaction. Each entry
// is claimed only while it is still searching, so a parallel run can never put a student in two matches; a lost
// claim undoes everything and returns null. Members with auto-accept for the group they get start confirmed.
async function createMatch(found, term, userByStudent, now) {
  const confirmWindow = new Date(now.getTime() + SWAP_MARKET.CONFIRM_HOURS * 60 * 60 * 1000);
  const deadline = new Date(term.swapDeadline);
  const expiresAt = confirmWindow < deadline ? confirmWindow : deadline;
  const members = found.members.map((member) => ({
    entry: member.entry._id,
    student: member.entry.student,
    user: userByStudent.get(String(member.entry.student)),
    fromTemplate: member.entry.fromTemplate,
    fromGroup: member.entry.fromGroup,
    toTemplate: member.toTemplate,
    toGroup: member.toGroup,
    rank: member.rank,
    confirmed: member.autoAccept,
    autoAccepted: member.autoAccept,
    confirmedAt: member.autoAccept ? now : null,
  }));
  if (members.some((member) => !member.user)) return null;

  let match;
  try {
    match = await runInTransaction(async (session) => {
      const [created] = await SwapMatch.create(
        [
          {
            term: term._id,
            type: found.type,
            members,
            memberKey: found.memberKey,
            status: SWAP_MATCH_STATUS.PENDING,
            expiresAt,
          },
        ],
        { session },
      );
      for (const member of members) {
        const history = [
          { event: SWAP_ENTRY_EVENTS.MATCHED, at: now, match: created._id, note: '' },
        ];
        if (member.autoAccepted) {
          history.push({
            event: SWAP_ENTRY_EVENTS.CONFIRMED,
            at: now,
            match: created._id,
            note: 'Auto-accepted',
          });
        }
        const claimed = await SwapEntry.updateOne(
          { _id: member.entry, status: SWAP_ENTRY_STATUS.SEARCHING },
          {
            $set: { status: SWAP_ENTRY_STATUS.ON_HOLD, currentMatch: created._id },
            $push: { history: { $each: history } },
          },
          { session },
        );
        if (claimed.modifiedCount !== 1) throw new Error(CLAIM_LOST);
      }
      return created;
    });
  } catch (error) {
    if (error?.message === CLAIM_LOST) return null;
    throw error;
  }

  // Everyone auto-accepted: nobody needs to be asked, the swap happens now.
  if (members.every((member) => member.confirmed)) {
    const result = await completeMatch(match._id, now);
    return { match, completed: result.completed };
  }
  const deadlineText = formatDeadline(expiresAt);
  await Promise.all(
    members.map((member) =>
      notifyEvent('swapMarket.matchFound', {
        users: [member.user],
        requestId: match._id,
        toGroup: member.toGroup,
        rank: member.rank,
        type: found.type,
        autoAccepted: member.autoAccepted,
        deadline: deadlineText,
      }),
    ),
  );
  // Rule 11: match found also sends an email. Not awaited, so a slow mail server never holds up matching.
  emailMatchFound({ _id: match._id, type: found.type, members }, { deadline: deadlineText });
  return { match, completed: false };
}

// Closes the searching entries whose student is no longer in the group the entry was made from (they moved through
// the manual swap flow, or their schedule is gone). Returns the entries that are still valid.
async function dropStaleEntries(entries, termId, now) {
  if (entries.length === 0) return [];
  const schedules = await Schedule.find({
    term: termId,
    student: { $in: entries.map((e) => e.student) },
  })
    .select('student template status')
    .lean();
  const scheduleByStudent = new Map(schedules.map((s) => [String(s.student), s]));
  const live = [];
  for (const entry of entries) {
    const schedule = scheduleByStudent.get(String(entry.student));
    const valid =
      schedule &&
      schedule.status === SCHEDULE_STATUSES.PROCESSED &&
      String(schedule.template) === String(entry.fromTemplate);
    if (valid) live.push(entry);
    else await closeEntry(entry, { from: SWAP_ENTRY_STATUS.SEARCHING, reason: GROUP_CHANGED, now });
  }
  return live;
}

// SM-03: runs matching for one term. Expires overdue matches first; after the swap deadline it only expires what is
// left open. Returns { created, completed, closed } (matches created, matches completed at once, stale entries closed).
export async function runMatching(termId, { now = new Date() } = {}) {
  const term = await Term.findById(termId).select('academicYear season swapDeadline').lean();
  if (!term) throw ApiError.notFound('Term not found');

  await expireDueMatches(now);
  if (isPast(term.swapDeadline, now)) {
    await expireTermEntries(term, now);
    return { created: 0, completed: 0, closed: 0 };
  }

  const searching = await SwapEntry.find({ term: term._id, status: SWAP_ENTRY_STATUS.SEARCHING })
    .select('student fromTemplate fromGroup preferences createdAt')
    .lean();
  const live = await dropStaleEntries(searching, term._id, now);
  const closed = searching.length - live.length;
  if (live.length < 2) return { created: 0, completed: 0, closed };

  const ended = await SwapMatch.find({
    term: term._id,
    status: { $in: [SWAP_MATCH_STATUS.CANCELLED, SWAP_MATCH_STATUS.EXPIRED] },
  })
    .select('memberKey')
    .lean();
  const found = findSwapMatches(live, { blockedKeys: new Set(ended.map((m) => m.memberKey)) });
  if (found.length === 0) return { created: 0, completed: 0, closed };

  const students = await Student.find({ _id: { $in: live.map((e) => e.student) } })
    .select('user')
    .lean();
  const userByStudent = new Map(students.map((s) => [String(s._id), s.user]));

  let created = 0;
  let completed = 0;
  const matched = [];
  for (const candidate of found) {
    const result = await createMatch(candidate, term, userByStudent, now);
    if (!result) continue;
    created += 1;
    if (result.completed) completed += 1;
    else matched.push(...candidate.members.map((m) => m.entry.student));
  }
  // On hold keeps "Swap Request Open"; recomputing keeps the derived status honest anyway.
  await Promise.all(matched.map((studentId) => recomputeWorkflowState(studentId)));
  return { created, completed, closed };
}

// The background sweep (every SWAP_MARKET.SWEEP_MINUTES): expires overdue matches and entries, then runs matching
// in every term that still has searching entries. Returns { terms, created, completed, closed }.
export async function runSwapMarketSweep(now = new Date()) {
  lastSweepAt = now;
  await expireDueMatches(now);
  const termIds = await SwapEntry.distinct('term', {
    status: { $in: [SWAP_ENTRY_STATUS.SEARCHING, SWAP_ENTRY_STATUS.ON_HOLD] },
  });
  const totals = { terms: termIds.length, created: 0, completed: 0, closed: 0 };
  for (const termId of termIds) {
    const result = await runMatching(termId, { now });
    totals.created += result.created;
    totals.completed += result.completed;
    totals.closed += result.closed;
  }
  return totals;
}
