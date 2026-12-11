import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import AcademicRecord from '../../models/AcademicRecord.js';
import Course from '../../models/Course.js';
import ExtraHoursRequest from '../../models/ExtraHoursRequest.js';
import Offering from '../../models/Offering.js';
import Preference from '../../models/Preference.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  ACADEMIC_STANDING,
  CREDIT_HOUR_LIMITS,
  EXTRA_HOURS_DECISION,
  SETTLEMENT_STATUS,
} from '../../config/constants.js';
import {
  advisingStudentFor,
  approvedExtraHours,
  mandatoryCandidatesFor,
  termFor,
} from '../../services/advisingCourses.service.js';
import { canEditDraft } from '../../services/draftAccess.js';
import { isAdvisingOpen } from '../../services/preference.service.js';
import { bachelorTermOf } from '../../services/bachelorTerm.js';
import { computeEligibleCourses } from '../../services/eligibleCourses.service.js';
import { buildAcademicHistory } from '../../services/academicHistory.service.js';
import {
  allowedCreditHours,
  isOnProbation,
  standardHourAllowance,
} from '../../services/creditRules.service.js';
import { isGraduatingWithinYear } from '../../services/extraHours.service.js';
import { idOf, keyOf } from './schedule.js';

// Everything the schedule agent knows about one advising student and one term, read fresh for every request (seats,
// requests and drafts change). All queries run in parallel and reuse the project's own rule functions, so the agent
// applies exactly the rules the draft editor applies.

// The course catalogue changes rarely: it is kept for a minute so a conversation does not reload it every message.
const CATALOGUE_TTL_MS = 60_000;
let catalogueCache = { at: 0, courses: null };

async function loadCatalogue() {
  if (catalogueCache.courses && Date.now() - catalogueCache.at < CATALOGUE_TTL_MS)
    return catalogueCache.courses;
  const courses = await Course.find({}).lean();
  catalogueCache = { at: Date.now(), courses };
  return courses;
}

// For tests: forget the cached catalogue.
export function clearCatalogueCache() {
  catalogueCache = { at: 0, courses: null };
}

const termLabel = (term) => `${term.season} ${term.academicYear}`;

// A slot as the agent sees it, with the seats left.
const slotView = (slot) => ({
  id: idOf(slot),
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
  maxCapacity: slot.maxCapacity,
  remaining: (slot.maxCapacity ?? 0) - (slot.assignedCount ?? 0),
});

// How many catalogue courses list each course as a prerequisite ("unlocks"): used to rank eligible courses.
function unlockCounts(courses) {
  const counts = new Map();
  for (const course of courses) {
    for (const code of course.prerequisites ?? [])
      counts.set(keyOf(code), (counts.get(keyOf(code)) ?? 0) + 1);
  }
  return counts;
}

// The extra-hours requests of the term as the agent explains them.
const extraHoursView = (request) => ({
  id: idOf(request),
  status: request.status, // pending | approved | rejected | withdrawn ...
  settlementStatus: request.settlement?.status ?? null, // awaiting_payment_choice | paid | deferred... | refunded ...
  totalHours: request.totalHours,
  courses: (request.courses ?? []).map((c) => ({
    code: c.courseCode,
    hours: c.hours,
    isRepeat: c.isRepeat,
  })),
  createdAt: request.createdAt,
  // the hours count in the schedule (same filter as approvedExtraHours)
  counts:
    request.status === EXTRA_HOURS_DECISION.APPROVED &&
    ![SETTLEMENT_STATUS.REFUNDED, SETTLEMENT_STATUS.CANCELLED].includes(request.settlement?.status),
  paymentPending:
    request.status === EXTRA_HOURS_DECISION.APPROVED &&
    request.settlement?.status === SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
});

/**
 * Loads the facts for (viewer, student ID, term). Throws the same errors as the draft editor: 404 for an unknown
 * student, 403 when an Advisor asks about a student who is not assigned to them, 404 when no term is open.
 */
export async function loadFacts(viewer, studentId, { termId } = {}) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  if (!term) throw ApiError.notFound('No academic term is open for advising');

  const [
    schedule,
    preference,
    records,
    offerings,
    catalogue,
    mandatory,
    extraRequests,
    bachelor,
    approvedExtra,
  ] = await Promise.all([
    AdvisingSchedule.findOne({ student: student._id, term: term._id }).lean(),
    Preference.findOne({ student: student._id, term: term._id }).lean(),
    AcademicRecord.find({ student: student._id }).populate('course', 'code name').lean(),
    Offering.find({ term: term._id, isPublished: true }).lean(),
    loadCatalogue(),
    mandatoryCandidatesFor(student, term),
    ExtraHoursRequest.find({ student: student._id, term: term._id }).sort({ createdAt: 1 }).lean(),
    bachelorTermOf(student._id, term),
    approvedExtraHours(student._id, term._id),
  ]);

  // A draft may still use an offering that was unpublished later: it is loaded too, like the draft editor does.
  const knownIds = new Set(offerings.map((o) => idOf(o)));
  const missingIds = (schedule?.entries ?? [])
    .map((e) => idOf(e.offering))
    .filter((id) => !knownIds.has(id));
  const extraOfferings = missingIds.length
    ? await Offering.find({ _id: { $in: missingIds } }).lean()
    : [];
  const allOfferings = [...offerings, ...extraOfferings];

  const coursesById = new Map(catalogue.map((c) => [idOf(c), c]));
  const catalogueByKey = new Map(catalogue.map((c) => [keyOf(c.code), c]));
  const offeringsById = new Map(allOfferings.map((o) => [idOf(o), o]));

  // The published offering of each course in this term, with its slots and seats.
  const offeringsByCode = new Map();
  for (const offering of offerings) {
    const course = coursesById.get(idOf(offering.course));
    if (!course) continue;
    offeringsByCode.set(keyOf(course.code), {
      offeringId: idOf(offering),
      code: course.code,
      slots: (offering.slots ?? []).map(slotView),
    });
  }

  // REQ-070 eligibility, from the project's own pure function; REQ-060 keeps only the project's courses.
  const populated = offerings.map((o) => ({
    ...o,
    course: coursesById.get(idOf(o.course)) ?? null,
  }));
  let eligible = computeEligibleCourses({ student, term, offerings: populated, records });
  const bachelorCodes = new Set((bachelor?.allowedCodes ?? []).map(keyOf));
  if (bachelor) eligible = eligible.filter((c) => bachelorCodes.has(keyOf(c.code)));

  const history = buildAcademicHistory(student, records, []);
  const allowance = allowedCreditHours(student);
  const graduating = isGraduatingWithinYear(student);
  // the same two signs of probation as the extra-hours rules use: the GPA (REQ-059) or the stored standing
  const onProbation =
    isOnProbation(student) || student.academicStanding === ACADEMIC_STANDING.PROBATION;

  // The courses already in the draft: their slots (entries) and the chosen codes.
  const entries = (schedule?.entries ?? []).map((e) => ({
    offeringId: idOf(e.offering),
    slotId: idOf(e.slotId),
    week: e.week ?? null,
    courseCode: e.courseCode,
    slotType: e.slotType,
  }));

  return {
    viewer: { id: idOf(viewer), role: viewer.role },
    student: {
      id: idOf(student),
      studentId: student.studentId,
      fullName: student.user?.fullName ?? '',
      major: student.major ?? null,
      currentSemester: student.currentSemester,
      gpa: student.gpa ?? null,
      completedHours: student.completedHours ?? null,
      standing: student.academicStanding ?? null,
      advisingReasons: student.advisingReasons ?? [],
      onProbation,
      graduatingWithinYear: graduating,
    },
    term: {
      id: idOf(term),
      label: termLabel(term),
      season: term.season,
      academicYear: term.academicYear,
      advisingDeadline: term.advisingDeadline,
      isOpen: isAdvisingOpen(term),
    },
    hours: {
      allowance, // null when the student's semester has no allowance (REQ-059)
      standard: standardHourAllowance(student.currentSemester),
      approvedExtra,
      maximum: CREDIT_HOUR_LIMITS.maximumHours,
      // hours a student who does not graduate within a year may add above the allowance (REQ-083)
      extraLimit: graduating ? null : CREDIT_HOUR_LIMITS.extraHoursMaxNotGraduatingWithinYear,
    },
    schedule: schedule
      ? {
          id: idOf(schedule),
          status: schedule.status,
          isEditable: canEditDraft(term, schedule, viewer),
          version: schedule.updatedAt ? new Date(schedule.updatedAt).toISOString() : null,
          // true when every slot of `entries` already holds the student's seat (REQ-076); a draft saved before REQ-076
          // holds none, so its slots are not the student's own seats
          seatsHeld: Boolean(schedule.seatsHeld),
          entries,
          mandatoryCourses: schedule.mandatoryCourses ?? [],
          addedCourses: schedule.addedCourses ?? [],
        }
      : null,
    canCreateDraft: !schedule && isAdvisingOpen(term),
    preferences: preference
      ? {
          items: [...(preference.items ?? [])].sort((a, b) => a.priority - b.priority),
          note: preference.note ?? '',
          updatedAt: preference.updatedAt ?? preference.submittedAt ?? null,
        }
      : null,
    history: {
      passed: new Set(history.completedCourses.map((c) => keyOf(c.courseCode))),
      current: new Set(history.currentCourses.map((c) => keyOf(c.courseCode))),
    },
    mandatory: {
      candidates: mandatory.candidates,
      removed: mandatory.removed,
    },
    extraHours: extraRequests.map(extraHoursView),
    bachelor: bachelor ? { allowedCodes: bachelor.allowedCodes ?? [] } : null,
    catalogue: catalogueByKey,
    unlocks: unlockCounts(catalogue),
    offeringsByCode,
    eligible,
    // the raw documents the project's validateDraft needs for a dry run (REQ-079)
    raw: { student, term, schedule, records, offeringsById, coursesById, bachelor },
  };
}
