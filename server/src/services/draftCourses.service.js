import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';
import { runInTransaction } from '../utils/transaction.js';
import { ADVISING_SCHEDULE_STATUS } from '../config/constants.js';
import { allowedCreditHours } from './creditRules.service.js';
import { applySeatChanges, heldEntries } from './advisingSeats.js';
import { assertDraftEditable, canEditDraft } from './draftAccess.js';
import { bachelorAddProblem, bachelorTermOf, bachelorTermView } from './bachelorTerm.js';
import { computeEligibleCourses } from './eligibleCourses.service.js';
import {
  approvedExtraHours,
  mandatoryCandidatesFor,
  mandatoryFirstProblem,
  missingMandatoryCourses,
  scheduleContext,
} from './advisingCourses.service.js';

// REQ-071: add an eligible non-mandatory course to an advising student's draft schedule.
// REQ-072: remove a non-mandatory course from it.
// The flow of the workbook: a course is chosen (REQ-071), its slots are picked (REQ-075/076) and the validation reports
// "missing required slots" (REQ-079). The chosen courses are kept in AdvisingSchedule.addedCourses (the codes). A course
// whose slots were picked in the editor without being added here is still a course of the draft, so it is listed here and
// can be removed here too. Mandatory courses are chosen in REQ-063 and leave the schedule only through a removal
// request (REQ-064 to 069).

const idOf = (value) => String(value?._id ?? value ?? '');
const termLabel = (term) => `${term.season} ${term.academicYear}`;
const sum = (values) => values.reduce((total, value) => total + value, 0);

// A course is added or removed only in a draft the viewer may edit: before the advising deadline, or a reopened
// draft for the Coordinator after it (REQ-082, draftAccess.js).
const assertEditable = (schedule, term, viewer) => assertDraftEditable(term, schedule, viewer);

// What every check needs: the student's records and the term's published offerings (with their courses).
async function termData(student, term) {
  const [records, offerings] = await Promise.all([
    AcademicRecord.find({ student: student._id }).populate('course', 'code name').lean(),
    Offering.find({ term: term._id, isPublished: true }).populate('course').lean(),
  ]);
  const offeringsById = new Map(offerings.map((offering) => [idOf(offering), offering]));
  const coursesById = new Map(offerings.filter((o) => o.course).map((o) => [idOf(o.course), o.course]));
  return { records, offerings, offeringsById, coursesById };
}

// The courses of the draft that are not mandatory: the added ones plus any course whose slots were picked.
// A course that is still mandatory (REQ-061, not taken out by an approved removal) is left out: REQ-063/064 own it.
function draftCourseCodes(schedule, mandatoryKeys) {
  const codes = new Map(); // key -> code as stored
  for (const code of schedule.addedCourses ?? []) codes.set(codeKey(code), code);
  for (const entry of schedule.entries ?? []) {
    if (!codes.has(codeKey(entry.courseCode))) codes.set(codeKey(entry.courseCode), entry.courseCode);
  }
  for (const code of schedule.mandatoryCourses ?? []) codes.delete(codeKey(code));
  for (const key of mandatoryKeys) codes.delete(key);
  return codes;
}

async function courseDetails(codes, offerings) {
  const known = new Map();
  for (const offering of offerings) {
    if (offering.course) known.set(codeKey(offering.course.code), offering.course);
  }
  const unknown = [...codes.entries()].filter(([key]) => !known.has(key)).map(([, code]) => code);
  if (unknown.length) {
    const docs = await Course.find({ code: { $in: unknown } }, 'code name creditHours', {
      collation: CODE_COLLATION,
    }).lean();
    for (const doc of docs) known.set(codeKey(doc.code), doc);
  }
  return known;
}

// The answer of all three endpoints: the draft's non-mandatory courses and the eligible courses that can still be added.
async function present({ viewer, student, term, schedule }) {
  const [{ records, offerings, offeringsById, coursesById }, mandatory, bachelor] = await Promise.all([
    termData(student, term),
    mandatoryCandidatesFor(student, term),
    bachelorTermOf(student._id, term),
  ]);
  const mandatoryKeys = new Set(mandatory.candidates.map((c) => codeKey(c.courseCode)));
  const codes = draftCourseCodes(schedule, mandatoryKeys);
  const details = await courseDetails(codes, offerings);
  const offeredKeys = new Set(offerings.filter((o) => o.course).map((o) => codeKey(o.course.code)));
  const slotsByCourse = new Map();
  for (const entry of schedule.entries ?? []) {
    const key = codeKey(entry.courseCode);
    slotsByCourse.set(key, (slotsByCourse.get(key) ?? 0) + 1);
  }
  const added = new Set((schedule.addedCourses ?? []).map(codeKey));

  const courses = [...codes.entries()]
    .map(([key, code]) => ({
      courseCode: code,
      courseName: details.get(key)?.name ?? null,
      creditHours: details.get(key)?.creditHours ?? 0,
      slotsPicked: slotsByCourse.get(key) ?? 0,
      offered: offeredKeys.has(key),
      added: added.has(key),
    }))
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

  // REQ-070: the same eligibility as the eligible-courses list; in the bachelor term only the project's approved courses.
  // The eligible list shows mandatory candidates too (REQ-070 PM decision), but they are chosen in REQ-063, not added here.
  const eligibleAll = computeEligibleCourses({ student, term, offerings, records });
  const allowed = new Set((bachelor?.allowedCodes ?? []).map(codeKey));
  const eligible = eligibleAll
    .filter((course) => !mandatoryKeys.has(codeKey(course.code)))
    .filter((course) => !codes.has(codeKey(course.code)))
    .filter((course) => !bachelor || allowed.has(codeKey(course.code)))
    .map((course) => ({
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      type: course.type,
      recommendedSemester: course.recommendedSemester,
      prerequisites: course.prerequisites ?? [], // REQ-070 details, shown in the editor's course list
    }));

  // REQ-063: other courses wait until the mandatory courses are chosen (or their removal is approved)
  const missing = missingMandatoryCourses(schedule, term, { offeringsById, coursesById, mandatory: mandatory.candidates });
  return {
    term: { id: idOf(term), academicYear: term.academicYear, season: term.season },
    isEditable: canEditDraft(term, schedule, viewer), // REQ-082: the Coordinator may edit a reopened draft late
    courses,
    eligible,
    addBlockedReason: missing.length
      ? `Choose the mandatory courses first: ${missing.map((c) => c.courseCode).join(', ')}. Include them or request their removal`
      : null,
    bachelorTerm: bachelorTermView(bachelor),
  };
}

// GET: the draft's non-mandatory courses and what can be added.
export async function getDraftCourses(viewer, studentId, { termId } = {}) {
  return present({ viewer, ...(await scheduleContext(viewer, studentId, termId)) });
}

// The hours of every course the draft holds, each counted once: slots picked, mandatory courses chosen, courses added.
async function selectedHoursOf(schedule, { offerings, candidates }) {
  const codes = new Map();
  for (const entry of schedule.entries ?? []) codes.set(codeKey(entry.courseCode), entry.courseCode);
  for (const code of schedule.mandatoryCourses ?? []) codes.set(codeKey(code), code);
  for (const code of schedule.addedCourses ?? []) codes.set(codeKey(code), code);

  const known = new Map();
  for (const candidate of candidates) known.set(codeKey(candidate.courseCode), candidate.creditHours ?? 0);
  const details = await courseDetails(codes, offerings);
  for (const [key, course] of details) known.set(key, course.creditHours ?? 0);
  return sum([...codes.keys()].map((key) => known.get(key) ?? 0));
}

// POST (REQ-071): { termId?, courseCode }. Refused, with the reason, when the course is not eligible, is mandatory, is already
// in the draft, when mandatory courses are not chosen yet, in the bachelor term unless it is a project course, and when
// it would take the schedule above the allowed hours plus the approved extra hours (REQ-063).
export async function addCourseToDraft(viewer, studentId, { termId, courseCode }) {
  const context = await scheduleContext(viewer, studentId, termId);
  const { student, term, schedule } = context;
  assertEditable(schedule, term, viewer);

  const [data, mandatory, bachelor] = await Promise.all([
    termData(student, term),
    mandatoryCandidatesFor(student, term),
    bachelorTermOf(student._id, term),
  ]);
  const key = codeKey(courseCode);

  // REQ-063: a mandatory candidate is chosen with the mandatory courses, never added here. Checked before eligibility,
  // because the eligible list includes mandatory candidates (REQ-070 PM decision).
  if (mandatory.candidates.some((c) => codeKey(c.courseCode) === key)) {
    throw ApiError.badRequest(
      `${courseCode} is a mandatory course for this student: choose it with the mandatory courses`,
      [{ path: 'courseCode', message: 'This is a mandatory course' }],
    );
  }

  // REQ-070: only an eligible course
  const eligible = computeEligibleCourses({ student, term, offerings: data.offerings, records: data.records });
  const course = eligible.find((item) => codeKey(item.code) === key);
  if (!course) {
    throw ApiError.badRequest(
      `${courseCode} is not an eligible course for ${studentId} in ${termLabel(term)}`,
      [{ path: 'courseCode', message: 'This course is not eligible' }],
    );
  }

  const mandatoryKeys = new Set(mandatory.candidates.map((c) => codeKey(c.courseCode)));
  if (draftCourseCodes(schedule, mandatoryKeys).has(key)) {
    throw ApiError.conflict(`${course.code} is already in the draft`);
  }

  // REQ-060 (docs/schema.md "Bachelor term"): in the bachelor term only the project's approved courses can be added
  const outsideProject = bachelorAddProblem(bachelor, schedule.entries, [{ courseCode: course.code }]);
  if (outsideProject) throw ApiError.badRequest(outsideProject, [{ path: 'courseCode', message: outsideProject }]);

  // REQ-063: mandatory courses are chosen before the other courses
  const notFirst = mandatoryFirstProblem(schedule, term, [{ courseCode: course.code }], {
    offeringsById: data.offeringsById,
    coursesById: data.coursesById,
    mandatory: mandatory.candidates,
  });
  if (notFirst) throw ApiError.badRequest(notFirst, [{ path: 'courseCode', message: notFirst }]);

  // REQ-063: no more hours than the allowance plus the approved extra hours. Same rule as creditHourBlockers: a semester
  // without an allowance has no limit. In the bachelor term the project's courses are extra hours that the approved
  // bachelor request already covers.
  const allowed = allowedCreditHours(student);
  if (!bachelor && allowed !== null) {
    const selected = await selectedHoursOf(schedule, { offerings: data.offerings, candidates: mandatory.candidates });
    const total = selected + (course.creditHours ?? 0);
    if (total > allowed) {
      const approvedHours = await approvedExtraHours(schedule.student, schedule.term);
      if (total > allowed + approvedHours) {
        const message =
          `Adding ${course.code} (${course.creditHours} hours) would make ${total} hours, but ${allowed + approvedHours} are allowed` +
          `${approvedHours ? ` (including ${approvedHours} approved extra hours)` : ''}. Request extra hours for it first`;
        throw ApiError.badRequest(message, [{ path: 'courseCode', message }]);
      }
    }
  }

  // The version of the draft (REQ-074) belongs to the picked slots, which do not change here, so it is left alone: an
  // editor with unsaved slot picks is not made outdated by adding a course.
  const saved = await AdvisingSchedule.findOneAndUpdate(
    { _id: schedule._id, status: ADVISING_SCHEDULE_STATUS.DRAFT },
    { $addToSet: { addedCourses: course.code }, $set: { updatedBy: viewer._id } },
    { returnDocument: 'after', timestamps: false },
  ).lean();
  if (!saved) throw ApiError.conflict('This draft was changed by someone else. Reload it and try again');
  return present({ viewer, student, term, schedule: saved });
}

// DELETE (REQ-072): a non-mandatory course leaves the draft, with the slots picked for it. A mandatory course cannot be
// removed here: it leaves only through an approved removal request (REQ-064 to 069).
export async function removeCourseFromDraft(viewer, studentId, courseCode, { termId } = {}) {
  const { student, term, schedule } = await scheduleContext(viewer, studentId, termId);
  assertEditable(schedule, term, viewer);

  const mandatory = await mandatoryCandidatesFor(student, term);
  const key = codeKey(courseCode);
  const mandatoryKeys = new Set(mandatory.candidates.map((c) => codeKey(c.courseCode)));
  if (mandatoryKeys.has(key) || (schedule.mandatoryCourses ?? []).some((code) => codeKey(code) === key)) {
    throw ApiError.conflict(
      `${courseCode} is a mandatory course. To take it out of the schedule, request its removal and wait for the Coordinator's decision`,
    );
  }
  const codes = draftCourseCodes(schedule, mandatoryKeys);
  if (!codes.has(key)) throw ApiError.notFound(`${courseCode} is not in this draft`);

  // One transaction: the course leaves the added list, its slots leave the entries and every seat they held is given
  // back (REQ-076/078, advisingSeats.js, never below 0). The filter repeats the draft's version, so the seats given back
  // are exactly those of the entries read above; a draft saved meanwhile is refused and nothing changes. The version
  // changes, because the entries do: an editor that still has the old draft is told to reload when it saves.
  // a draft saved before REQ-076 holds no seats, so none is given back (heldEntries)
  const released = heldEntries(schedule).filter((entry) => codeKey(entry.courseCode) === key);
  const saved = await runInTransaction(async (session) => {
    await applySeatChanges({ added: [], removed: released }, () => courseCode, session);
    const updated = await AdvisingSchedule.findOneAndUpdate(
      { _id: schedule._id, status: ADVISING_SCHEDULE_STATUS.DRAFT, updatedAt: schedule.updatedAt },
      [
        {
          $set: {
            addedCourses: {
              $filter: {
                input: { $ifNull: ['$addedCourses', []] },
                as: 'added',
                cond: { $ne: [{ $toLower: '$$added' }, { $literal: key }] },
              },
            },
            entries: {
              $filter: {
                input: { $ifNull: ['$entries', []] },
                as: 'entry',
                cond: { $ne: [{ $toLower: '$$entry.courseCode' }, { $literal: key }] },
              },
            },
            updatedBy: viewer._id,
            updatedAt: '$$NOW',
          },
        },
      ],
      { returnDocument: 'after', timestamps: false, updatePipeline: true, session },
    ).lean();
    // throwing here rolls the seats back too
    if (!updated) throw ApiError.conflict('This draft was changed by someone else. Reload it and try again');
    return updated;
  });
  return present({ viewer, student, term, schedule: saved });
}
