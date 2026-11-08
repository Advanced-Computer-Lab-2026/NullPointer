import AcademicRecord from '../models/AcademicRecord.js';
import Offering from '../models/Offering.js';
import { ApiError } from '../utils/ApiError.js';
import { MAJOR_TO_CATALOGUE, ROLES } from '../config/constants.js';
import { codeKey } from '../utils/courseCode.js';
import { buildMeta, parsePage } from '../utils/pagination.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import {
  buildAcademicHistory,
  buildMandatoryCandidates,
  findViewableStudent,
} from './academicHistory.service.js';

// REQ-070 (Advisor / Coordinator): the courses an advising student is eligible to take in a term,
// besides the mandatory ones (REQ-061). An advisor sees only the advising students assigned to them
// (like REQ-062); a coordinator sees any advising student. The student lookup is the one REQ-061 uses.
//
// A course is eligible when its offering is published in the term and:
//   1. the student has not completed it (and is not taking it now),
//   2. the student has passed all of its prerequisites,
//   3. it is offered in the term's season.
// Failed and unattended courses are the mandatory candidates (REQ-061) and are not repeated here.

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

// Pure (no database): the eligible courses among the term's published offerings.
export function computeEligibleCourses({ student, term, offerings, records }) {
  const keysOf = (list) => new Set(list.map((c) => codeKey(c.courseCode)));

  const history = buildAcademicHistory(student, records, []);
  const passed = keysOf(history.completedCourses);
  const blocked = new Set([
    ...passed, // completed
    ...keysOf(history.currentCourses), // being taken now
    ...keysOf(buildMandatoryCandidates(student, records).courses), // REQ-061 lists these instead
  ]);
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];

  return offerings
    .filter((o) => o.isPublished && o.course)
    .filter(({ course }) => {
      if (blocked.has(codeKey(course.code))) return false;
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

  const student = await findViewableStudent(viewer, studentId);
  // An advisor sees only the advising students assigned to them; a coordinator sees any (like REQ-062).
  if (viewer.role === ROLES.ADVISOR && idOf(student.advisor) !== idOf(viewer._id)) {
    throw ApiError.forbidden(
      'You can only view eligible courses of advising students assigned to you',
    );
  }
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
  const all = computeEligibleCourses({ student, term, offerings, records });

  const { page, limit, skip } = parsePage(pageQuery);
  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName ?? '',
      major: student.major ?? null,
      currentSemester: student.currentSemester,
    },
    term: { id: idOf(term), academicYear: term.academicYear, season: term.season },
    items: all.slice(skip, skip + limit),
    meta: buildMeta({ page, limit, total: all.length }),
  };
}
