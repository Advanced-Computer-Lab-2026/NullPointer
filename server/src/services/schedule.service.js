import { ApiError } from '../utils/ApiError.js';
import {
  ROLES,
  WEEK_DAYS,
  SLOT_TYPES,
  SLOT_TYPE_VALUES,
  SCHEDULE_STATUSES,
  SCHEDULE_STATUS_VALUES,
  ADVISING_SCHEDULE_STATUS,
  ADVISING_SCHEDULE_STATUS_VALUES,
} from '../config/constants.js';
import { findStudentByUserId, findStudentByStudentId, findSchedules } from './scheduleLookup.js';

// ---------------------------------------------------------------------------
// Visibility rules (REQ-031)
// ---------------------------------------------------------------------------

// Every status a schedule can have: standard schedules (REQ-030) and advising schedules (REQ-062 on).
const ALL_STATUSES = [...new Set([...SCHEDULE_STATUS_VALUES, ...ADVISING_SCHEDULE_STATUS_VALUES])];
// An advising student sees their own schedule once it is ready for review (REQ-080) or processed, never a draft.
const STUDENT_STATUSES = [SCHEDULE_STATUSES.PROCESSED, ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW];

/**
 * Which schedule statuses a viewer may see for a student, or null if they may not see it at all.
 * - Normal student: only their own processed standard schedule (REQ-030).
 * - Advising student: only their own schedule, once it is ready for review (REQ-080) or processed; never a draft.
 * - Advisor: only the advising students assigned to them (the student's `advisor`), including drafts.
 * - Coordinator: any student's schedule. Administrator: any student's schedule, read-only.
 */
export function visibleStatuses(viewerRole, targetRole, isOwnSchedule, isAssignedAdvisor = false) {
  switch (viewerRole) {
    case ROLES.NORMAL_STUDENT:
      return isOwnSchedule ? [SCHEDULE_STATUSES.PROCESSED] : null;
    case ROLES.ADVISING_STUDENT:
      return isOwnSchedule ? [...STUDENT_STATUSES] : null;
    case ROLES.ADVISOR:
      return targetRole === ROLES.ADVISING_STUDENT && isAssignedAdvisor ? [...ALL_STATUSES] : null;
    case ROLES.COORDINATOR:
    case ROLES.ADMINISTRATOR:
      return [...ALL_STATUSES];
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Pure helpers: turn a stored schedule into what the screens need
// ---------------------------------------------------------------------------

const overlaps = (a, b) => a.startTime < b.endTime && b.startTime < a.endTime;
// Week A and week B sessions never meet, so they cannot clash with each other.
const sameWeeks = (a, b) => !a.week || !b.week || a.week === b.week;
const minutesBetween = (start, end) => {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh * 60 + em - (sh * 60 + sm);
};
// Slot types are stored in lowercase (lecture / tutorial / lab, see the Offering model). Older data may be capitalised.
const slotTypeOf = (type) => String(type ?? '').toLowerCase();
const byDayThenTime = (a, b) =>
  WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime);

/**
 * The picked slots of a schedule: an advising schedule lists them in `entries`;
 * a standard schedule keeps `entries` empty and uses its group's template.
 */
function pickedSlots(schedule, templatesById) {
  const entries = schedule?.entries ?? [];
  if (entries.length) return entries;
  const template = templatesById?.get(String(schedule?.template));
  return (template?.courses ?? []).flatMap((course) => {
    const slots = course.slots?.length
      ? course.slots
      : (course.slotIds ?? []).map((slotId) => ({ slotId, week: null }));
    return slots.map(({ slotId, week }) => ({ offering: course.offering, slotId, week }));
  });
}

/**
 * One row per assigned lecture/tutorial/lab, with its course details.
 * Picks whose offering, slot or course no longer exists are skipped.
 */
export function toSessions(schedule, offeringsById, coursesById, templatesById) {
  const sessions = [];
  for (const pick of pickedSlots(schedule, templatesById)) {
    const offering = offeringsById.get(String(pick.offering));
    const slot = offering?.slots?.find((s) => String(s._id) === String(pick.slotId));
    if (!offering || !slot) continue;
    const course = coursesById.get(String(offering.course)) ?? {};
    sessions.push({
      offeringId: String(offering._id),
      courseCode: course.code ?? pick.courseCode,
      courseName: course.name ?? '',
      creditHours: course.creditHours ?? 0,
      courseType: course.type ?? null,
      instructors: offering.instructors ?? [],
      slotId: String(slot._id),
      type: slotTypeOf(slot.type ?? pick.slotType),
      groupNumber: slot.groupNumber,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      week: pick.week ?? null, // 'A' or 'B' = every other week, null = every week
    });
  }
  return sessions;
}

/** REQ-031: Saturday–Thursday calendar, with days off and timetable clashes marked. */
export function buildWeeklyCalendar(sessions = []) {
  const days = WEEK_DAYS.map((day) => {
    const daySessions = sessions
      .filter((s) => s.day === day)
      .map((s) => ({ ...s, hasClash: false }))
      .sort(
        (a, b) =>
          a.startTime.localeCompare(b.startTime) ||
          SLOT_TYPE_VALUES.indexOf(a.type) - SLOT_TYPE_VALUES.indexOf(b.type),
      );
    for (let i = 0; i < daySessions.length; i += 1) {
      for (let j = i + 1; j < daySessions.length; j += 1) {
        if (overlaps(daySessions[i], daySessions[j]) && sameWeeks(daySessions[i], daySessions[j])) {
          daySessions[i].hasClash = true;
          daySessions[j].hasClash = true;
        }
      }
    }
    return { day, isDayOff: daySessions.length === 0, sessions: daySessions };
  });

  const all = days.flatMap((d) => d.sessions);
  return {
    days,
    daysOff: days.filter((d) => d.isDayOff).map((d) => d.day),
    summary: {
      totalCourses: new Set(all.map((s) => s.offeringId)).size,
      totalSessions: all.length,
      earliestStart: all.length ? all.map((s) => s.startTime).sort()[0] : null,
      latestEnd: all.length
        ? all
            .map((s) => s.endTime)
            .sort()
            .at(-1)
        : null,
      hasClashes: all.some((s) => s.hasClash),
    },
  };
}

/** REQ-032: each registered course once, its credit hours and components, plus the total credit hours. */
export function summarizeCourses(sessions = []) {
  const courses = new Map();
  for (const s of sessions) {
    if (!courses.has(s.offeringId)) {
      courses.set(s.offeringId, {
        offeringId: s.offeringId,
        code: s.courseCode,
        name: s.courseName,
        creditHours: s.creditHours,
        courseType: s.courseType,
        types: new Set(),
      });
    }
    courses.get(s.offeringId).types.add(s.type);
  }
  const list = [...courses.values()]
    .map(({ types, ...c }) => ({ ...c, components: SLOT_TYPE_VALUES.filter((t) => types.has(t)) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return {
    courses: list,
    courseCount: list.length,
    totalCreditHours: list.reduce((sum, c) => sum + c.creditHours, 0),
  };
}

/** REQ-033: one registered course with its assigned lecture, tutorial and lab details, or null if not registered. */
export function buildCourseDetails(sessions, offeringId) {
  const own = sessions.filter((s) => s.offeringId === String(offeringId)).sort(byDayThenTime);
  if (!own.length) return null;
  const pick = ({ slotId, type, groupNumber, day, startTime, endTime, room, week }) => ({
    slotId,
    type,
    groupNumber,
    day,
    startTime,
    endTime,
    room,
    week,
  });
  const ofType = (type) => own.filter((s) => s.type === type).map(pick);
  // a session held every other week counts as half its length per week
  const minutes = own.reduce(
    (sum, s) => sum + minutesBetween(s.startTime, s.endTime) * (s.week ? 0.5 : 1),
    0,
  );
  const [first] = own;
  return {
    offeringId: first.offeringId,
    code: first.courseCode,
    name: first.courseName,
    creditHours: first.creditHours,
    courseType: first.courseType,
    instructors: first.instructors,
    lectures: ofType(SLOT_TYPES.LECTURE),
    tutorials: ofType(SLOT_TYPES.TUTORIAL),
    labs: ofType(SLOT_TYPES.LAB),
    totalSessions: own.length,
    weeklyHours: Math.round((minutes / 60) * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Loading the schedule a viewer is allowed to see
// ---------------------------------------------------------------------------

const studentSummary = (profile) => ({
  studentId: profile.studentId,
  fullName: profile.user?.fullName ?? '',
  role: profile.user?.role ?? null,
  major: profile.major ?? null,
  currentSemester: profile.currentSemester,
});

const termSummary = (term) =>
  term
    ? {
        id: String(term._id),
        academicYear: term.academicYear,
        season: term.season,
        teachingStart: term.teachingStart,
        teachingEnd: term.teachingEnd,
      }
    : null;

/**
 * The student's current schedule that the viewer may see: the latest term (by term start) with a visible schedule,
 * or the requested term. onlyProcessed limits it to final schedules (REQ-049).
 * In a term with an AdvisingSchedule, findSchedules() ignores any Schedule record, so a reopened (draft) advising
 * schedule hides the term from the student instead of showing an older record.
 */
export async function loadVisibleSchedule(
  viewerRole,
  profile,
  { isOwn, termId, onlyProcessed = false, isAssignedAdvisor = false } = {},
) {
  const targetRole = profile.user?.role;
  const statuses = visibleStatuses(viewerRole, targetRole, isOwn, isAssignedAdvisor);
  if (!statuses) {
    throw ApiError.forbidden(
      viewerRole === ROLES.ADVISOR && targetRole === ROLES.ADVISING_STUDENT
        ? 'You can only view the schedules of advising students assigned to you'
        : "You are not allowed to view this student's schedule",
    );
  }
  const allowed = onlyProcessed
    ? statuses.filter((s) => s === SCHEDULE_STATUSES.PROCESSED)
    : statuses;

  const { schedules, termsById, templatesById, offeringsById, coursesById } = await findSchedules(
    profile._id,
    allowed,
    termId,
  );
  const withTerm = schedules
    .map((schedule) => ({ schedule, term: termsById.get(String(schedule.term)) }))
    .filter((x) => x.term)
    .sort((a, b) => new Date(b.term.termStart) - new Date(a.term.termStart));

  if (!withTerm.length) {
    const what = onlyProcessed ? 'processed schedule' : 'schedule';
    throw ApiError.notFound(
      isOwn ? `Your ${what} is not available yet` : `No ${what} is available for this student`,
    );
  }

  const { schedule, term } = withTerm[0];
  return {
    header: {
      scheduleId: String(schedule._id),
      student: studentSummary(profile),
      term: termSummary(term),
      kind: schedule.kind ?? null,
      groupNumber: schedule.groupNumber ?? null,
      status: schedule.status,
      isFinal: schedule.status === SCHEDULE_STATUSES.PROCESSED,
      updatedAt: schedule.updatedAt ?? null,
    },
    sessions: toSessions(schedule, offeringsById, coursesById, templatesById),
  };
}

async function ownProfile(user) {
  const profile = await findStudentByUserId(user._id);
  if (!profile) throw ApiError.notFound('Student profile not found for this account');
  return profile;
}

// ---------------------------------------------------------------------------
// Use cases called by the controller
// ---------------------------------------------------------------------------

// REQ-031: a student views their own weekly schedule
export async function getMyWeeklySchedule(user, { termId } = {}) {
  const { header, sessions } = await loadVisibleSchedule(user.role, await ownProfile(user), {
    isOwn: true,
    termId,
  });
  return { ...header, weekDays: WEEK_DAYS, ...buildWeeklyCalendar(sessions) };
}

// REQ-031: an advisor, coordinator or administrator views a student's weekly schedule
export async function getStudentWeeklySchedule(viewer, studentId, { termId } = {}) {
  const profile = await findStudentByStudentId(studentId);
  if (!profile) throw ApiError.notFound(`No student found with ID ${studentId}`);
  const { header, sessions } = await loadVisibleSchedule(viewer.role, profile, {
    isOwn: false,
    termId,
    isAssignedAdvisor: String(profile.advisor?._id ?? profile.advisor ?? '') === String(viewer._id),
  });
  return { ...header, weekDays: WEEK_DAYS, ...buildWeeklyCalendar(sessions) };
}

// REQ-032: a student views their registered courses, each course's credit hours and the total
export async function getMyRegisteredCourses(user, { termId } = {}) {
  const { header, sessions } = await loadVisibleSchedule(user.role, await ownProfile(user), {
    isOwn: true,
    termId,
  });
  return { ...header, ...summarizeCourses(sessions) };
}

// REQ-033: a student selects a registered course and views its lecture, tutorial and lab details
export async function getMyCourseDetails(user, offeringId, { termId } = {}) {
  const { header, sessions } = await loadVisibleSchedule(user.role, await ownProfile(user), {
    isOwn: true,
    termId,
  });
  const course = buildCourseDetails(sessions, offeringId);
  if (!course) throw ApiError.notFound('This course is not one of your registered courses');
  return { scheduleId: header.scheduleId, term: header.term, status: header.status, course };
}

// REQ-049: everything needed to print or download the student's PROCESSED schedule
export async function getMyProcessedScheduleForExport(user, { termId } = {}) {
  const { header, sessions } = await loadVisibleSchedule(user.role, await ownProfile(user), {
    isOwn: true,
    termId,
    onlyProcessed: true,
  });
  return { ...header, ...buildWeeklyCalendar(sessions), registered: summarizeCourses(sessions) };
}
