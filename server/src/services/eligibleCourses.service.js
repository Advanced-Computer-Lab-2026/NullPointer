import AcademicRecord from '../models/AcademicRecord.js';
import Offering from '../models/Offering.js';
import { ApiError } from '../utils/ApiError.js';
import { MAJOR_TO_CATALOGUE, ROLES } from '../config/constants.js';
import { codeKey } from '../utils/courseCode.js';
import { buildMeta, parsePage } from '../utils/pagination.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import { bachelorTermOf, bachelorTermView } from './bachelorTerm.js';
import { buildAcademicHistory, findViewableStudent } from './academicHistory.service.js';

// REQ-070 (Advisor / Coordinator): the courses an advising student is eligible to take in a term,
// besides the mandatory ones (REQ-061). Any advisor or coordinator
// sees any advising student, not only the assigned ones. The student lookup is the one REQ-061 uses.
//
// A course is eligible when its offering is published in the term and:
//   1. the student has not completed it (and is not taking it now),
//   2. the student has passed all of its prerequisites,
//   3. it is offered in the term's season,
//   4. it belongs to the student's major (Course.majors uses the catalogue codes CSEN and DMET; humanities list both).
// Courses of any semester are listed (a later semester's course too): the semester is shown, not used as a filter.
// A course that passes these rules is listed even if it is a mandatory candidate (a failed or unattended course, REQ-061):
// PM decision.

const idOf = (value) => String(value?._id ?? value ?? '');

const slotView = (slot) => ({
  id: idOf(slot),
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  remainingCapacity: slot.maxCapacity - (slot.assignedCount ?? 0),
});

/**
 * True when the course is meant for the student's major. A course without majors, or a student whose major has no
 * catalogue code, is not filtered out. REQ-079 repeats this check for the courses already in a draft.
 */
export function isForMajor(course, student) {
  const catalogueMajor = MAJOR_TO_CATALOGUE[student?.major];
  const majors = course?.majors ?? [];
  return !catalogueMajor || !majors.length || majors.includes(catalogueMajor);
}

// Pure (no database): the eligible courses among the term's published offerings.
export function computeEligibleCourses({ student, term, offerings, records }) {
  const keysOf = (list) => new Set(list.map((c) => codeKey(c.courseCode)));

  const history = buildAcademicHistory(student, records, []);
  const passed = keysOf(history.completedCourses);
  const blocked = new Set([
    ...passed, // completed
    ...keysOf(history.currentCourses), // being taken now
    // Mandatory candidates (failed or unattended) are NOT blocked: they are listed when they pass the rules (PM decision).
  ]);
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];

  return offerings
    .filter((o) => o.isPublished && o.course)
    .filter(({ course }) => {
      if (blocked.has(codeKey(course.code))) return false;
      if (!isForMajor(course, student)) return false;
      if (!course.offeringSeasons?.includes(term.season)) return false;
      return (course.prerequisites ?? []).every((code) => passed.has(codeKey(code)));
    })
    .map(({ _id, course, instructors, slots }) => ({
      offeringId: idOf(_id),
      code: course.code,
      name: course.name,
      type: course.type,
      creditHours: course.creditHours,
      lectureHours: course.lectureHours ?? 0,
      tutorialHours: course.tutorialHours ?? 0,
      labHours: course.labHours ?? 0,
      majors: course.majors ?? [],
      offeringSeasons: course.offeringSeasons ?? [],
      // information only, not a filter (the workbook does not define a progression rule)
      recommendedSemester:
        course.recommendedSemesters?.find((s) => s.major === catalogueMajor)?.semester ?? null,
      recommendedSemesters: (course.recommendedSemesters ?? []).map(({ major, semester }) => ({
        major,
        semester,
      })),
      prerequisites: course.prerequisites ?? [],
      instructors: instructors ?? [],
      slots: (slots ?? []).map(slotView),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

// GET: `studentId` is a student ID such as 64-10001; `termId` is optional (default: the term open for advising).
export async function getEligibleCourses(viewer, studentId, { termId, ...pageQuery } = {}) {
  if (![ROLES.ADVISOR, ROLES.COORDINATOR].includes(viewer.role)) throw ApiError.forbidden();

  // Any advisor or coordinator may view any advising student (findViewableStudent refuses other students).
  const student = await findViewableStudent(viewer, studentId);
  const term = termId ? await findTermById(termId) : await findOpenAdvisingTerm();
  if (!term) {
    throw ApiError.notFound(
      termId ? 'Academic term not found' : 'No academic term is open for advising',
    );
  }

  const [records, offerings] = await Promise.all([
    AcademicRecord.find({ student: student._id }).populate('course', 'code name').lean(),
    Offering.find({ term: term._id, isPublished: true }).populate('course').lean(),
  ]);
  const eligible = computeEligibleCourses({ student, term, offerings, records });
  // REQ-060: in the student's bachelor term only the bachelor project's approved courses can be added
  // (docs/schema.md, "Bachelor term"); `bachelorTerm` tells the panel why the list is short.
  const bachelor = await bachelorTermOf(student._id, term);
  const allowed = new Set((bachelor?.allowedCodes ?? []).map(codeKey));
  const all = bachelor ? eligible.filter((course) => allowed.has(codeKey(course.code))) : eligible;

  const { page, limit, skip } = parsePage(pageQuery);
  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName ?? '',
      major: student.major ?? null,
      currentSemester: student.currentSemester,
    },
    term: { id: idOf(term), academicYear: term.academicYear, season: term.season },
    bachelorTerm: bachelorTermView(bachelor),
    items: all.slice(skip, skip + limit),
    meta: buildMeta({ page, limit, total: all.length }),
  };
}
