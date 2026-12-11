import { ADVISOR_MEETING_STATUS } from '../config/constants.js';
import AdvisorMeeting from '../models/AdvisorMeeting.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';

// Advisor office hours, advisor side: the advisor's own meetings, marking them attended or no-show, and a short
// note per meeting. The note is for the advisor only.

const { BOOKED, CANCELLED, ATTENDED, NO_SHOW } = ADVISOR_MEETING_STATUS;

// Defaults waiting for Omar's confirmation. Change them here only.
const OUTCOME_POLICY = Object.freeze({
  mustHaveStarted: true, // only a meeting with startAt <= now can be marked
  markableStatuses: [BOOKED, ATTENDED, NO_SHOW], // not cancelled; an outcome can be changed later
});

const NOTE_STATUSES = [BOOKED, ATTENDED, NO_SHOW];

const STUDENT_POPULATE = [
  { path: 'student', select: 'studentId' },
  { path: 'studentUser', select: 'fullName' },
];

const hasStarted = (meeting, now) => new Date(meeting.startAt) <= now;

const canMark = (meeting, now) =>
  OUTCOME_POLICY.markableStatuses.includes(meeting.status) &&
  (!OUTCOME_POLICY.mustHaveStarted || hasStarted(meeting, now));

export function presentAdvisorMeeting(meeting, now = new Date()) {
  return {
    id: String(meeting._id),
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    status: meeting.status,
    note: meeting.note ?? '',
    outcomeAt: meeting.outcomeAt ?? null,
    student: {
      name: meeting.studentUser?.fullName ?? null,
      studentId: meeting.student?.studentId ?? null,
    },
    canMarkOutcome: canMark(meeting, now),
    canEditNote: NOTE_STATUSES.includes(meeting.status),
  };
}

// GET /: `upcoming` lists the soonest first, every other view the latest first.
export async function listAdvisorMeetings(user, { status, when, page, limit }, now = new Date()) {
  const upcoming = when === 'upcoming';
  const filter = { advisor: user._id };
  if (status) filter.status = status;
  if (when) filter.startAt = upcoming ? { $gt: now } : { $lte: now };

  const order = upcoming ? 1 : -1;
  const { items, meta } = await paginate(AdvisorMeeting, filter, {
    page,
    limit,
    sort: { startAt: order, _id: order },
    populate: STUDENT_POPULATE,
  });
  return { items: items.map((meeting) => presentAdvisorMeeting(meeting, now)), meta };
}

const updateMeeting = (filter, update) =>
  AdvisorMeeting.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    .populate(STUDENT_POPULATE)
    .lean();

// The meeting as its advisor owns it. Unknown and someone else's meeting look the same (404).
async function findOwn(user, id) {
  const meeting = await AdvisorMeeting.findOne({ _id: id, advisor: user._id })
    .select('status startAt')
    .lean();
  if (!meeting) throw ApiError.notFound('Meeting not found.');
  return meeting;
}

const changed = () =>
  ApiError.conflict('This meeting was changed meanwhile. Reload the page and try again.');

// PATCH /:id/outcome
export async function setOutcome(user, id, { status, note }, now = new Date()) {
  const filter = {
    _id: id,
    advisor: user._id,
    status: { $in: OUTCOME_POLICY.markableStatuses },
    ...(OUTCOME_POLICY.mustHaveStarted ? { startAt: { $lte: now } } : {}),
  };
  const set = { status, outcomeBy: user._id, outcomeAt: now, ...(note ? { note } : {}) };
  const update = {
    $set: set,
    ...(note === '' ? { $unset: { note: 1 } } : {}),
    $push: { history: { action: status, by: user._id, at: now, ...(note ? { note } : {}) } },
  };

  const updated = await updateMeeting(filter, update);
  if (updated) return presentAdvisorMeeting(updated, now);

  // Nothing matched: find out why, to say it.
  const meeting = await findOwn(user, id);
  if (meeting.status === CANCELLED) {
    throw ApiError.conflict('A cancelled meeting cannot be marked.');
  }
  if (OUTCOME_POLICY.mustHaveStarted && !hasStarted(meeting, now)) {
    throw ApiError.badRequest('You can mark a meeting only after it has started.');
  }
  throw changed();
}

// PATCH /:id/note: writes, changes or (with an empty string) clears the note. The status stays.
export async function setNote(user, id, { note }, now = new Date()) {
  const updated = await updateMeeting(
    { _id: id, advisor: user._id, status: { $in: NOTE_STATUSES } },
    {
      ...(note ? { $set: { note } } : { $unset: { note: 1 } }),
      $push: { history: { action: 'note', by: user._id, at: now, ...(note ? { note } : {}) } },
    },
  );
  if (updated) return presentAdvisorMeeting(updated, now);

  const meeting = await findOwn(user, id);
  if (meeting.status === CANCELLED) {
    throw ApiError.conflict('A cancelled meeting cannot have a note.');
  }
  throw changed();
}
