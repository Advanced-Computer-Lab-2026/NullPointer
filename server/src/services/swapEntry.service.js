import SwapEntry from '../models/SwapEntry.js';
import SwapMatch from '../models/SwapMatch.js';
import SwapRequest from '../models/SwapRequest.js';
import Schedule from '../models/Schedule.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import {
  SCHEDULE_STATUSES,
  SWAP_ENTRY_ACTIVE_STATUSES,
  SWAP_ENTRY_EVENTS,
  SWAP_ENTRY_STATUS,
  SWAP_REQUEST_STATUS,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { getSwapDestinations } from './swapDestination.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { runMatching } from './swapMatching.service.js';
import { declineMatch, expireDueMatches, expireTermEntries } from './swapMatch.service.js';

// Sprint 3, Smart Swap Marketplace: the student's own marketplace entry.
//   SM-01  getEligibleGroups, createEntry   (join with 1 to 3 ranked groups)
//   SM-02  updateMyEntry, withdrawMyEntry   (edit while searching; withdraw at any time while active)
//   SM-07  getMyEntry                       (status, ranked groups, demand counts and the timeline)
// Matching (SM-03) runs straight after every create and edit; a matching failure never undoes the saved entry.
// The student does these things themselves, so they are not notified about them; matches, completions and
// cancellations are notified by swapMatch.service.js.

const ALREADY_ACTIVE =
  'You are already in the swap marketplace for this term. Edit or withdraw your entry instead';
const HAS_OPEN_REQUEST =
  'You have an open swap request. Withdraw it before you join the swap marketplace';
const NOT_IN_MARKET = 'You are not in the swap marketplace';
const ON_HOLD =
  'Your entry is part of a match waiting for confirmations. You can only withdraw it now';

// What the student sees as their status (rule 11 of the feature): the stored status plus, while on hold, whether
// they still have to answer the match.
export const SWAP_ENTRY_DISPLAY = Object.freeze({
  SEARCHING: 'searching',
  MATCH_FOUND: 'match_found',
  WAITING: 'waiting_for_others',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
  WITHDRAWN: 'withdrawn',
});

const same = (a, b) => String(a) === String(b);
const termLabel = (term) => `${term.academicYear} ${term.season}`;
// True once the deadline has passed (a moment exactly at the deadline is still allowed).
const isPast = (deadline, now) => now.getTime() > new Date(deadline).getTime();

// Finds the Student profile (id and user) of a logged-in user, or throws 404.
async function findStudentForUser(userId) {
  const student = await Student.findOne({ user: userId }).select('_id user').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

async function findTerm(termId) {
  const term = await Term.findById(termId).select('academicYear season swapDeadline').lean();
  if (!term) throw ApiError.notFound('Term not found');
  return term;
}

function assertBeforeDeadline(term, now) {
  if (isPast(term.swapDeadline, now)) {
    throw ApiError.forbidden(`The swap deadline for ${termLabel(term)} has passed`);
  }
}

// Runs matching for the term; a failure is logged and never undoes what the student saved.
async function matchNow(termId, now) {
  try {
    await runMatching(termId, { now });
  } catch (error) {
    console.error('Swap marketplace matching failed:', error);
  }
}

// Checks the ranked choices against the REQ-034 destinations and returns them as stored preferences (rank = place in
// the list). Throws 400 with a field error when a group is not an eligible destination.
async function toPreferences(userId, termId, choices) {
  const { currentGroup, destinations } = await getSwapDestinations(userId, termId);
  const byTemplate = new Map(destinations.map((group) => [String(group.templateId), group]));
  const wrong = choices.filter((choice) => !byTemplate.has(String(choice.templateId)));
  if (wrong.length > 0) {
    const ownGroup = wrong.some((choice) => same(choice.templateId, currentGroup.templateId));
    throw ApiError.badRequest('Choose only eligible groups', [
      {
        path: 'preferences',
        message: ownGroup
          ? 'Your current group cannot be one of your choices'
          : 'One of the chosen groups is not an eligible destination for your schedule',
      },
    ]);
  }
  return {
    currentGroup,
    preferences: choices.map((choice, index) => ({
      template: byTemplate.get(String(choice.templateId)).templateId,
      groupNumber: byTemplate.get(String(choice.templateId)).groupNumber,
      rank: index + 1,
      autoAccept: Boolean(choice.autoAccept),
    })),
  };
}

// The status the student sees (SM-07). `member` is their part of the current match, when on hold.
export function displayStatus(entry, member = null) {
  switch (entry.status) {
    case SWAP_ENTRY_STATUS.SEARCHING:
      return SWAP_ENTRY_DISPLAY.SEARCHING;
    case SWAP_ENTRY_STATUS.ON_HOLD:
      return member?.confirmed ? SWAP_ENTRY_DISPLAY.WAITING : SWAP_ENTRY_DISPLAY.MATCH_FOUND;
    case SWAP_ENTRY_STATUS.COMPLETED:
      return SWAP_ENTRY_DISPLAY.COMPLETED;
    case SWAP_ENTRY_STATUS.EXPIRED:
      return SWAP_ENTRY_DISPLAY.EXPIRED;
    default: {
      // Withdrawn: by the student themselves (no note), or closed by the system with a reason (cancelled).
      const last = (entry.history ?? []).at(-1);
      return last?.event === SWAP_ENTRY_EVENTS.WITHDRAWN && last.note
        ? SWAP_ENTRY_DISPLAY.CANCELLED
        : SWAP_ENTRY_DISPLAY.WITHDRAWN;
    }
  }
}

// The student's part of a pending match, without the other members (they stay anonymous, as in REQ-036).
function matchSummary(match, studentId) {
  const member = match.members.find((m) => same(m.student, studentId));
  if (!member) return null;
  return {
    _id: match._id,
    type: match.type,
    status: match.status,
    expiresAt: match.expiresAt,
    toGroup: member.toGroup,
    rank: member.rank,
    confirmed: member.confirmed,
    autoAccepted: member.autoAccepted,
    membersCount: match.members.length,
    confirmedCount: match.members.filter((m) => m.confirmed).length,
  };
}

// SM-07: how many other searching students want my group, and how many are in the groups I want (counts only).
async function demandOf(entry) {
  const others = {
    term: entry.term,
    status: SWAP_ENTRY_STATUS.SEARCHING,
    student: { $ne: entry.student },
  };
  const [wantMyGroup, inGroupsIWant] = await Promise.all([
    SwapEntry.countDocuments({ ...others, 'preferences.template': entry.fromTemplate }),
    SwapEntry.countDocuments({
      ...others,
      fromTemplate: { $in: entry.preferences.map((p) => p.template) },
    }),
  ]);
  return { wantMyGroup, inGroupsIWant };
}

// The entry as its student sees it: status, ranked groups, the current match (if on hold), the demand counts (while
// searching) and the timeline.
async function entryView(entry, term) {
  const match = entry.currentMatch
    ? await SwapMatch.findById(entry.currentMatch)
        .select('type status expiresAt members')
        .lean()
    : null;
  const current = match ? matchSummary(match, entry.student) : null;
  return {
    _id: entry._id,
    term: term
      ? {
          _id: term._id,
          academicYear: term.academicYear,
          season: term.season,
          swapDeadline: term.swapDeadline,
        }
      : { _id: entry.term },
    status: entry.status,
    displayStatus: displayStatus(entry, current),
    fromGroup: entry.fromGroup,
    preferences: [...entry.preferences]
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({
        templateId: p.template,
        groupNumber: p.groupNumber,
        rank: p.rank,
        autoAccept: Boolean(p.autoAccept),
      })),
    currentMatch: current,
    demand: entry.status === SWAP_ENTRY_STATUS.SEARCHING ? await demandOf(entry) : null,
    history: (entry.history ?? []).map((h) => ({
      event: h.event,
      at: h.at,
      match: h.match ?? null,
      note: h.note ?? '',
    })),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

// The student's active entry (searching or on hold), in `termId` when given, or null.
function findActiveEntry(studentId, termId) {
  const filter = { student: studentId, status: { $in: [...SWAP_ENTRY_ACTIVE_STATUSES] } };
  if (termId) filter.term = termId;
  return SwapEntry.findOne(filter).sort({ createdAt: -1 }).lean();
}

// SM-01: what the join form needs for a term: the term and its deadline, the student's current group and every
// group they may rank (the REQ-034 destinations, own group excluded), and what would stop them from joining.
export async function getEligibleGroups(userId, termId, now = new Date()) {
  const student = await findStudentForUser(userId);
  const term = await findTerm(termId);
  const [{ currentGroup, destinations }, schedule, openRequest, activeEntry] = await Promise.all([
    getSwapDestinations(userId, termId),
    Schedule.findOne({ student: student._id, term: term._id }).select('status').lean(),
    SwapRequest.exists({ student: student._id, status: SWAP_REQUEST_STATUS.OPEN }),
    findActiveEntry(student._id, term._id),
  ]);
  return {
    term: {
      _id: term._id,
      academicYear: term.academicYear,
      season: term.season,
      swapDeadline: term.swapDeadline,
    },
    deadlinePassed: isPast(term.swapDeadline, now),
    scheduleProcessed: schedule?.status === SCHEDULE_STATUSES.PROCESSED,
    hasOpenSwapRequest: Boolean(openRequest),
    activeEntryId: activeEntry?._id ?? null,
    currentGroup,
    destinations,
  };
}

// SM-01: joins the marketplace with 1 to 3 ranked groups. `preferences` is [{ templateId, autoAccept }] in priority
// order (the first is rank 1). Refused after the swap deadline (403), without a processed schedule (409), with an
// open REQ-035 request (409) or an active entry in the term (409). Matching runs immediately afterwards, so the
// returned entry may already be on hold in a match.
export async function createEntry(user, { term: termId, preferences: choices }, now = new Date()) {
  const student = await findStudentForUser(user._id);
  const term = await findTerm(termId);
  assertBeforeDeadline(term, now);

  const schedule = await Schedule.findOne({ student: student._id, term: term._id })
    .select('status template groupNumber')
    .lean();
  if (!schedule) throw ApiError.notFound('You do not have a standard schedule in this term');
  if (schedule.status !== SCHEDULE_STATUSES.PROCESSED) {
    throw ApiError.conflict('Your schedule in this term is not processed yet');
  }
  if (await SwapRequest.exists({ student: student._id, status: SWAP_REQUEST_STATUS.OPEN })) {
    throw ApiError.conflict(HAS_OPEN_REQUEST);
  }
  if (await findActiveEntry(student._id, term._id)) throw ApiError.conflict(ALREADY_ACTIVE);

  const { preferences } = await toPreferences(user._id, term._id, choices);
  let entry;
  try {
    entry = await SwapEntry.create({
      student: student._id,
      term: term._id,
      fromTemplate: schedule.template,
      fromGroup: schedule.groupNumber,
      preferences,
      status: SWAP_ENTRY_STATUS.SEARCHING,
      history: [{ event: SWAP_ENTRY_EVENTS.JOINED, at: now, match: null, note: '' }],
    });
  } catch (error) {
    // A second submission by the same student won the race (one active entry per student and term).
    if (error?.code === 11000) throw ApiError.conflict(ALREADY_ACTIVE);
    throw error;
  }

  await recomputeWorkflowState(student._id);
  await matchNow(term._id, now);
  const fresh = await SwapEntry.findById(entry._id).lean();
  return entryView(fresh ?? entry.toObject(), term);
}

// SM-02: replaces the ranked groups and auto-accept ticks while the entry is searching. On hold it can only be
// withdrawn (409). Matching runs again afterwards.
export async function updateMyEntry(
  user,
  { term: termId, preferences: choices },
  now = new Date(),
) {
  const student = await findStudentForUser(user._id);
  const entry = await findActiveEntry(student._id, termId);
  if (!entry) throw ApiError.notFound(NOT_IN_MARKET);
  if (entry.status === SWAP_ENTRY_STATUS.ON_HOLD) throw ApiError.conflict(ON_HOLD);
  const term = await findTerm(entry.term);
  assertBeforeDeadline(term, now);

  const { preferences } = await toPreferences(user._id, entry.term, choices);
  const result = await SwapEntry.updateOne(
    { _id: entry._id, status: SWAP_ENTRY_STATUS.SEARCHING },
    {
      $set: { preferences },
      $push: {
        history: { event: SWAP_ENTRY_EVENTS.EDITED, at: now, match: null, note: '' },
      },
    },
  );
  // Matched (or closed) between the read and the write.
  if (result.modifiedCount !== 1) throw ApiError.conflict(ON_HOLD);

  await matchNow(entry.term, now);
  const fresh = await SwapEntry.findById(entry._id).lean();
  return entryView(fresh, term);
}

// SM-02: leaves the marketplace. A searching entry is withdrawn at once; an entry on hold cancels its match for
// everyone (SM-06), and the other members go back to searching. Returns the entry after it.
export async function withdrawMyEntry(user, { term: termId } = {}, now = new Date()) {
  const student = await findStudentForUser(user._id);
  const entry = await findActiveEntry(student._id, termId);
  if (!entry) throw ApiError.notFound(NOT_IN_MARKET);

  if (entry.status === SWAP_ENTRY_STATUS.ON_HOLD && entry.currentMatch) {
    await declineMatch(user, entry.currentMatch, { withdraw: true }, now);
  } else {
    const result = await SwapEntry.updateOne(
      { _id: entry._id, status: SWAP_ENTRY_STATUS.SEARCHING },
      {
        $set: { status: SWAP_ENTRY_STATUS.WITHDRAWN, currentMatch: null },
        $push: {
          history: { event: SWAP_ENTRY_EVENTS.WITHDRAWN, at: now, match: null, note: '' },
        },
      },
    );
    if (result.modifiedCount !== 1) {
      throw ApiError.conflict('Your entry changed meanwhile. Reload the page and try again');
    }
    await recomputeWorkflowState(student._id);
  }

  const [fresh, term] = await Promise.all([
    SwapEntry.findById(entry._id).lean(),
    Term.findById(entry.term).select('academicYear season swapDeadline').lean(),
  ]);
  return entryView(fresh, term);
}

// SM-07: the student's entry (the active one, otherwise the latest), in `termId` when given, or null when they
// never joined. Overdue matches are expired first, and an entry past the term's swap deadline is expired, so the
// page never shows a status that is already out of date.
export async function getMyEntry(userId, { term: termId } = {}, now = new Date()) {
  const student = await findStudentForUser(userId);
  await expireDueMatches(now);

  let entry = await findActiveEntry(student._id, termId);
  if (!entry) {
    const filter = { student: student._id };
    if (termId) filter.term = termId;
    entry = await SwapEntry.findOne(filter).sort({ createdAt: -1 }).lean();
  }
  if (!entry) return null;

  const term = await Term.findById(entry.term).select('academicYear season swapDeadline').lean();
  if (term && SWAP_ENTRY_ACTIVE_STATUSES.includes(entry.status) && isPast(term.swapDeadline, now)) {
    await expireTermEntries(term, now);
    entry = (await SwapEntry.findById(entry._id).lean()) ?? entry;
  }
  return entryView(entry, term);
}
