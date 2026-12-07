import SwapEntry from '../models/SwapEntry.js';
import SwapMatch from '../models/SwapMatch.js';
import SwapRequest from '../models/SwapRequest.js';
import Schedule from '../models/Schedule.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import {
  SCHEDULE_STATUSES,
  SWAP_ENTRY_EVENTS,
  SWAP_ENTRY_STATUS,
  SWAP_MATCH_STATUS,
  SWAP_REQUEST_STATUS,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { getSwapDestinations } from './swapDestination.service.js';
import { emailSwapCompleted } from './swapMarketEmail.service.js';

// Sprint 3, Smart Swap Marketplace: the life of a match after the matching engine created it.
//   SM-04  getMyMatch, confirmMatch, declineMatch   (the student routes call these)
//   SM-05  completeMatch                            (when the last member confirms)
//   SM-06  releaseMatch, expireDueMatches, expireTermEntries, closeEntry
// Every change that touches several documents runs in one transaction; notifications go out after it is saved.

const TIME_ZONE = 'Africa/Cairo';
const NOT_PENDING = 'This match is no longer waiting for confirmations';
const REASONS = Object.freeze({
  declined: 'Another student in the match declined it.',
  withdrew: 'Another student in the match left the swap marketplace.',
  changed: 'A schedule in the match changed before the swap could be completed.',
  expired: 'Not everyone confirmed the match in time.',
  deadline: 'The swap deadline passed, so your marketplace entry expired.',
});
const CLOSED_BY_MARKET_NOTE = 'Closed automatically because your marketplace swap completed';

// "7 Dec 2026, 15:30" in Cairo time, for messages.
export function formatDeadline(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(date));
}

// Finds the Student profile (id and user) of a logged-in user, or throws 404.
async function findStudentForUser(userId) {
  const student = await Student.findOne({ user: userId }).select('_id user').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

const same = (a, b) => String(a) === String(b);
const memberOf = (match, studentId) =>
  match.members.find((member) => same(member.student, studentId));

// Reruns matching for the term after entries went back to searching. Loaded lazily (the matching service imports
// this file). A failure here never undoes what was already saved.
async function rematch(termId, now) {
  try {
    const { runMatching } = await import('./swapMatching.service.js');
    await runMatching(termId, { now });
  } catch (error) {
    console.error('Swap marketplace rematch failed:', error);
  }
}

// Closes one entry for good (withdrawn by the system) and tells the student why. Used when the student's group changed
// outside the marketplace. `from` is the status it must still have.
export async function closeEntry(entry, { from, reason, now = new Date() }) {
  const result = await SwapEntry.updateOne(
    { _id: entry._id, status: from },
    {
      $set: { status: SWAP_ENTRY_STATUS.WITHDRAWN, currentMatch: null },
      $push: {
        history: { event: SWAP_ENTRY_EVENTS.WITHDRAWN, at: now, match: null, note: reason },
      },
    },
  );
  if (result.modifiedCount !== 1) return false;
  await recomputeWorkflowState(entry.student);
  const student = await Student.findById(entry.student).select('user').lean();
  if (student?.user) {
    await notifyEvent('swapMarket.entryClosed', {
      users: [student.user],
      requestId: entry._id,
      reason,
    });
  }
  return true;
}

// SM-06: ends a pending match (cancelled or expired) and decides what happens to each member's entry:
//   - `byStudent` (the member who declined or withdrew) goes to `byOutcome` (searching or withdrawn);
//   - members in `closeStudents` (their group changed) are closed;
//   - everyone else goes back to searching.
// Returns false when the match was no longer pending (someone else ended it first).
export async function releaseMatch(
  match,
  {
    status,
    reason,
    byStudent = null,
    byOutcome = SWAP_ENTRY_STATUS.WITHDRAWN,
    byEvent,
    closeStudents = [],
    now = new Date(),
  },
) {
  const outcomes = match.members.map((member) => {
    if (byStudent && same(member.student, byStudent)) {
      return {
        member,
        status: byOutcome,
        event: byEvent ?? SWAP_ENTRY_EVENTS.DECLINED,
        note: byOutcome === SWAP_ENTRY_STATUS.SEARCHING ? 'Declined and kept searching' : '',
      };
    }
    if (closeStudents.some((id) => same(id, member.student))) {
      return {
        member,
        status: SWAP_ENTRY_STATUS.WITHDRAWN,
        event: SWAP_ENTRY_EVENTS.WITHDRAWN,
        note: REASONS.changed,
      };
    }
    return {
      member,
      status: SWAP_ENTRY_STATUS.SEARCHING,
      event: SWAP_ENTRY_EVENTS.RELEASED,
      note: reason,
    };
  });

  const ended = await runInTransaction(async (session) => {
    const result = await SwapMatch.updateOne(
      { _id: match._id, status: SWAP_MATCH_STATUS.PENDING },
      { $set: { status, cancelReason: reason, cancelledBy: byStudent, endedAt: now } },
      { session },
    );
    if (result.modifiedCount !== 1) return false;
    for (const outcome of outcomes) {
      await SwapEntry.updateOne(
        { _id: outcome.member.entry, status: SWAP_ENTRY_STATUS.ON_HOLD, currentMatch: match._id },
        {
          $set: { status: outcome.status, currentMatch: null },
          $push: {
            history: { event: outcome.event, at: now, match: match._id, note: outcome.note },
          },
        },
        { session },
      );
    }
    return true;
  });
  if (!ended) return false;

  const eventKey =
    status === SWAP_MATCH_STATUS.EXPIRED ? 'swapMarket.expired' : 'swapMarket.cancelled';
  for (const outcome of outcomes) {
    await recomputeWorkflowState(outcome.member.student);
    if (byStudent && same(outcome.member.student, byStudent)) continue; // they did it themselves
    await notifyEvent(eventKey, {
      users: [outcome.member.user],
      requestId: match._id,
      reason,
      backToSearching: outcome.status === SWAP_ENTRY_STATUS.SEARCHING,
    });
  }
  return true;
}

// SM-06: expires every pending match whose confirmation window has passed; its members go back to searching.
// Returns how many matches this call expired.
export async function expireDueMatches(now = new Date()) {
  const due = await SwapMatch.find({
    status: SWAP_MATCH_STATUS.PENDING,
    expiresAt: { $lt: now },
  }).lean();
  let expired = 0;
  for (const match of due) {
    if (
      await releaseMatch(match, { status: SWAP_MATCH_STATUS.EXPIRED, reason: REASONS.expired, now })
    )
      expired += 1;
  }
  return expired;
}

// SM-06: after a term's swap deadline every entry still searching or on hold expires (matches of the term expire
// first: their window never goes past the deadline). Returns how many entries this call expired.
export async function expireTermEntries(term, now = new Date()) {
  const pending = await SwapMatch.find({
    term: term._id,
    status: SWAP_MATCH_STATUS.PENDING,
  }).lean();
  for (const match of pending) {
    await releaseMatch(match, { status: SWAP_MATCH_STATUS.EXPIRED, reason: REASONS.deadline, now });
  }
  const open = await SwapEntry.find({ term: term._id, status: SWAP_ENTRY_STATUS.SEARCHING })
    .select('_id student')
    .lean();
  let expired = 0;
  for (const entry of open) {
    const result = await SwapEntry.updateOne(
      { _id: entry._id, status: SWAP_ENTRY_STATUS.SEARCHING },
      {
        $set: { status: SWAP_ENTRY_STATUS.EXPIRED },
        $push: {
          history: {
            event: SWAP_ENTRY_EVENTS.EXPIRED,
            at: now,
            match: null,
            note: REASONS.deadline,
          },
        },
      },
    );
    if (result.modifiedCount !== 1) continue;
    expired += 1;
    await recomputeWorkflowState(entry.student);
    const student = await Student.findById(entry.student).select('user').lean();
    if (student?.user) {
      await notifyEvent('swapMarket.entryClosed', {
        users: [student.user],
        requestId: entry._id,
        reason: REASONS.deadline,
      });
    }
  }
  return expired;
}

// Checks one member immediately before the swap: their schedule is processed and still in the group they leave,
// their entry is still on hold for this match, and the group they get is still an eligible destination (REQ-034:
// published, same course set). Returns null when fine, or 'changed' / 'ineligible'.
async function checkMember(match, member) {
  const [schedule, entry] = await Promise.all([
    Schedule.findOne({ student: member.student, term: match.term })
      .select('status template groupNumber')
      .lean(),
    SwapEntry.findById(member.entry).select('status currentMatch').lean(),
  ]);
  if (
    !schedule ||
    schedule.status !== SCHEDULE_STATUSES.PROCESSED ||
    !same(schedule.template, member.fromTemplate)
  ) {
    return { problem: 'changed' };
  }
  if (
    !entry ||
    entry.status !== SWAP_ENTRY_STATUS.ON_HOLD ||
    !same(entry.currentMatch, match._id)
  ) {
    return { problem: 'changed' };
  }
  try {
    const { destinations } = await getSwapDestinations(member.user, match.term);
    if (!destinations.some((group) => same(group.templateId, member.toTemplate)))
      return { problem: 'ineligible' };
  } catch {
    return { problem: 'ineligible' };
  }
  return { schedule };
}

// SM-05: moves every member of a fully confirmed match at once. Revalidates the deadline and every member first;
// any problem cancels the match instead (members whose group changed are closed, the others go back to searching).
// In one transaction: the match is marked completed, each schedule moves to its new group's template only if it is
// still in the old one, each Student.groupNumber follows, the entries are completed, and any open manual swap request
// (REQ-035) of a member in this term is closed. Then statuses are recomputed and everyone is told their new group.
// Returns { completed, reason? }.
export async function completeMatch(matchId, now = new Date()) {
  const match = await SwapMatch.findById(matchId).lean();
  if (!match || match.status !== SWAP_MATCH_STATUS.PENDING)
    return { completed: false, reason: NOT_PENDING };
  if (!match.members.every((member) => member.confirmed))
    return { completed: false, reason: 'Waiting for confirmations' };

  const term = await Term.findById(match.term).select('swapDeadline').lean();
  if (!term || now.getTime() > new Date(term.swapDeadline).getTime()) {
    await releaseMatch(match, { status: SWAP_MATCH_STATUS.EXPIRED, reason: REASONS.deadline, now });
    return { completed: false, reason: REASONS.deadline };
  }

  const checks = await Promise.all(match.members.map((member) => checkMember(match, member)));
  const changed = match.members
    .filter((_, i) => checks[i].problem === 'changed')
    .map((m) => m.student);
  if (checks.some((check) => check.problem)) {
    await releaseMatch(match, {
      status: SWAP_MATCH_STATUS.CANCELLED,
      reason: REASONS.changed,
      closeStudents: changed,
      now,
    });
    await rematch(match.term, now);
    return { completed: false, reason: REASONS.changed };
  }

  try {
    await runInTransaction(async (session) => {
      const claimed = await SwapMatch.updateOne(
        { _id: match._id, status: SWAP_MATCH_STATUS.PENDING },
        { $set: { status: SWAP_MATCH_STATUS.COMPLETED, completedAt: now, endedAt: now } },
        { session },
      );
      if (claimed.modifiedCount !== 1) throw ApiError.conflict(NOT_PENDING);

      for (const [i, member] of match.members.entries()) {
        const moved = await Schedule.updateOne(
          { _id: checks[i].schedule._id, template: member.fromTemplate },
          { $set: { template: member.toTemplate, groupNumber: member.toGroup } },
          { session },
        );
        if (moved.modifiedCount !== 1) throw ApiError.conflict(REASONS.changed);
        await Student.updateOne(
          { _id: member.student },
          { $set: { groupNumber: member.toGroup } },
          { session },
        );
        const done = await SwapEntry.updateOne(
          { _id: member.entry, status: SWAP_ENTRY_STATUS.ON_HOLD, currentMatch: match._id },
          {
            $set: { status: SWAP_ENTRY_STATUS.COMPLETED },
            $push: {
              history: { event: SWAP_ENTRY_EVENTS.COMPLETED, at: now, match: match._id, note: '' },
            },
          },
          { session },
        );
        if (done.modifiedCount !== 1) throw ApiError.conflict(REASONS.changed);
        await SwapRequest.updateMany(
          { student: member.student, term: match.term, status: SWAP_REQUEST_STATUS.OPEN },
          {
            $set: { status: SWAP_REQUEST_STATUS.WITHDRAWN },
            $push: {
              history: {
                status: SWAP_REQUEST_STATUS.WITHDRAWN,
                by: null,
                at: now,
                note: CLOSED_BY_MARKET_NOTE,
              },
            },
          },
          { session },
        );
      }
    });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Someone else ended the match, or a schedule moved between the checks and the transaction.
    if (error.message === REASONS.changed) {
      await releaseMatch(match, {
        status: SWAP_MATCH_STATUS.CANCELLED,
        reason: REASONS.changed,
        now,
      });
      await rematch(match.term, now);
    }
    return { completed: false, reason: error.message };
  }

  for (const member of match.members) {
    await recomputeWorkflowState(member.student);
    await notifyEvent('swapMarket.completed', {
      users: [member.user],
      requestId: match._id,
      newGroup: member.toGroup,
      rank: member.rank,
    });
  }
  // Rule 11: completed also sends an email. Not awaited, so a slow mail server never holds up the response.
  emailSwapCompleted(match);
  return { completed: true };
}

// What one member sees of a match (SM-04). Other members stay anonymous: only how many there are and how many
// confirmed. `groups` carries the two timetables when they could be loaded.
function matchView(match, member, groups = null) {
  return {
    _id: match._id,
    term: match.term,
    type: match.type,
    status: match.status,
    expiresAt: match.expiresAt,
    createdAt: match.createdAt,
    completedAt: match.completedAt ?? null,
    cancelReason: match.cancelReason || null,
    membersCount: match.members.length,
    confirmedCount: match.members.filter((m) => m.confirmed).length,
    me: {
      fromGroup: member.fromGroup,
      toGroup: member.toGroup,
      rank: member.rank,
      confirmed: member.confirmed,
      autoAccepted: member.autoAccepted,
      confirmedAt: member.confirmedAt ?? null,
    },
    groups,
  };
}

// The current and new group timetables for the match page, or null if they cannot be loaded (for example after the
// swap, when the student's current group is the new one).
async function loadGroups(userId, match, member) {
  try {
    const { currentGroup, destinations } = await getSwapDestinations(userId, match.term);
    const target = destinations.find((group) => same(group.templateId, member.toTemplate));
    if (!same(currentGroup.templateId, member.fromTemplate) || !target) return null;
    return { current: currentGroup, next: target };
  } catch {
    return null;
  }
}

// Loads a match the logged-in student is a member of; anyone else gets 404 (members stay anonymous).
async function loadMyMatch(userId, matchId) {
  const student = await findStudentForUser(userId);
  const match = await SwapMatch.findById(matchId).lean();
  const member = match && memberOf(match, student._id);
  if (!member) throw ApiError.notFound('Swap match not found');
  return { student, match, member };
}

// SM-04: one match as its member sees it, with both timetables. An overdue match is expired first.
export async function getMyMatch(user, matchId, now = new Date()) {
  let { match, member } = await loadMyMatch(user._id, matchId);
  if (match.status === SWAP_MATCH_STATUS.PENDING && new Date(match.expiresAt) < now) {
    await releaseMatch(match, { status: SWAP_MATCH_STATUS.EXPIRED, reason: REASONS.expired, now });
    ({ match, member } = await loadMyMatch(user._id, matchId));
  }
  const groups =
    match.status === SWAP_MATCH_STATUS.PENDING ? await loadGroups(user._id, match, member) : null;
  return matchView(match, member, groups);
}

// SM-04 and SM-05: the student confirms their part of a pending match. Confirming twice is harmless. When this was
// the last confirmation the swap is completed straight away. Returns the match view after it.
export async function confirmMatch(user, matchId, now = new Date()) {
  const { student, match, member } = await loadMyMatch(user._id, matchId);
  if (match.status !== SWAP_MATCH_STATUS.PENDING) throw ApiError.conflict(NOT_PENDING);
  if (new Date(match.expiresAt) < now) {
    await releaseMatch(match, { status: SWAP_MATCH_STATUS.EXPIRED, reason: REASONS.expired, now });
    await rematch(match.term, now);
    throw ApiError.conflict(
      'This match expired before everyone confirmed. You are back in the marketplace',
    );
  }

  if (!member.confirmed) {
    const result = await SwapMatch.updateOne(
      {
        _id: match._id,
        status: SWAP_MATCH_STATUS.PENDING,
        members: { $elemMatch: { student: student._id, confirmed: false } },
      },
      { $set: { 'members.$.confirmed': true, 'members.$.confirmedAt': now } },
    );
    if (result.modifiedCount === 1) {
      await SwapEntry.updateOne(
        { _id: member.entry },
        {
          $push: {
            history: { event: SWAP_ENTRY_EVENTS.CONFIRMED, at: now, match: match._id, note: '' },
          },
        },
      );
    }
  }

  const fresh = await SwapMatch.findById(match._id).lean();
  if (
    !fresh ||
    (fresh.status !== SWAP_MATCH_STATUS.PENDING && fresh.status !== SWAP_MATCH_STATUS.COMPLETED)
  ) {
    throw ApiError.conflict(NOT_PENDING);
  }
  if (fresh.status === SWAP_MATCH_STATUS.PENDING && fresh.members.every((m) => m.confirmed)) {
    await completeMatch(fresh._id, now);
  }
  const after = await SwapMatch.findById(match._id).lean();
  return matchView(after, memberOf(after, student._id));
}

// SM-04 and SM-06: the student declines a pending match (or leaves the marketplace while on hold, with
// `withdraw: true`). The match is cancelled for everyone; the others go back to searching and matching runs again.
// `keepSearching` puts the decliner's own entry back to searching too; otherwise it is withdrawn.
// Returns { matchStatus, entryStatus }.
export async function declineMatch(
  user,
  matchId,
  { keepSearching = false, withdraw = false } = {},
  now = new Date(),
) {
  const { student, match } = await loadMyMatch(user._id, matchId);
  if (match.status !== SWAP_MATCH_STATUS.PENDING) throw ApiError.conflict(NOT_PENDING);

  const entryStatus =
    keepSearching && !withdraw ? SWAP_ENTRY_STATUS.SEARCHING : SWAP_ENTRY_STATUS.WITHDRAWN;
  const released = await releaseMatch(match, {
    status: SWAP_MATCH_STATUS.CANCELLED,
    reason: withdraw ? REASONS.withdrew : REASONS.declined,
    byStudent: student._id,
    byOutcome: entryStatus,
    byEvent: withdraw ? SWAP_ENTRY_EVENTS.WITHDRAWN : SWAP_ENTRY_EVENTS.DECLINED,
    now,
  });
  if (!released) throw ApiError.conflict(NOT_PENDING);
  await rematch(match.term, now);
  return { matchStatus: SWAP_MATCH_STATUS.CANCELLED, entryStatus };
}
