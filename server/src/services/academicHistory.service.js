import Student from '../models/Student.js';
import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';
import { MAJOR_TO_CATALOGUE, ROLES, SITTINGS, TERM_SEASONS } from '../config/constants.js';

const OBJECT_ID = /^[a-f\d]{24}$/i;

// Oldest first: academic year, then season, then sitting (regular before makeups).
const compareRecords = (a, b) =>
  a.academicYear.localeCompare(b.academicYear) ||
  TERM_SEASONS.indexOf(a.season) - TERM_SEASONS.indexOf(b.season) ||
  SITTINGS.indexOf(a.sitting) - SITTINGS.indexOf(b.sitting);

const populateStudent = (query) =>
  query.populate('user', 'fullName email role').populate('advisor', 'fullName email').lean();

// Who may see which student (REQ-054/055/056):
// an advising student only themselves; an advisor or coordinator any advising student.
// `ref` is "me", a Student _id or a student ID such as 64-10001.
export async function findViewableStudent(viewer, ref) {
  if (viewer.role === ROLES.ADVISING_STUDENT) {
    const own = await populateStudent(Student.findOne({ user: viewer._id }));
    if (!own) throw ApiError.notFound('Student profile not found');
    const isOwn = ref.toLowerCase() === 'me' || ref === String(own._id) || ref === own.studentId;
    if (!isOwn) throw ApiError.forbidden('You can view only your own academic history');
    return own;
  }
  if (![ROLES.ADVISOR, ROLES.COORDINATOR].includes(viewer.role)) throw ApiError.forbidden();
  if (ref.toLowerCase() === 'me') throw ApiError.badRequest('Enter the ID of an advising student');

  const filter = OBJECT_ID.test(ref) ? { _id: ref } : { studentId: ref };
  const student = await populateStudent(Student.findOne(filter));
  if (!student) throw ApiError.notFound('Student not found');
  if (student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.forbidden('Academic history is available for advising students only');
  }
  return student;
}

const studentSummary = (student) => ({
  id: String(student._id),
  studentId: student.studentId,
  fullName: student.user?.fullName ?? null,
  email: student.user?.email ?? null,
  major: student.major ?? null,
  currentSemester: student.currentSemester,
  gpa: typeof student.gpa === 'number' ? student.gpa : null,
  completedHours: student.completedHours ?? 0,
  advisor: student.advisor
    ? { fullName: student.advisor.fullName, email: student.advisor.email }
    : null,
});

// Pure (no database): completed, current and remaining courses of one student. REQ-054.
// `catalogue` = the core and huma courses of the student's major.
export function buildAcademicHistory(student, records, catalogue) {
  const sorted = [...records].sort(compareRecords);
  // The latest attempt of a course decides where it is shown (failed, then passed in a makeup = completed).
  const latestByCourse = new Map();
  for (const record of sorted) latestByCourse.set(record.courseCode, record);
  const latest = [...latestByCourse.values()].sort(
    (a, b) => compareRecords(a, b) || a.courseCode.localeCompare(b.courseCode),
  );

  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];

  const completedCourses = latest
    .filter((r) => r.status === 'passed')
    .map((r) => ({
      courseCode: r.courseCode,
      courseName: r.courseName,
      creditHours: r.creditHours,
      grade: r.grade ?? null,
      gradePoint: r.gradePoint ?? null,
      academicYear: r.academicYear,
      season: r.season,
      sitting: r.sitting,
    }));

  const currentCourses = latest
    .filter((r) => r.status === 'current')
    .map((r) => ({
      courseCode: r.courseCode,
      courseName: r.courseName,
      creditHours: r.creditHours,
      academicYear: r.academicYear,
      season: r.season,
    }));

  const remainingCourses = (catalogueMajor ? catalogue : [])
    .filter((c) => !['passed', 'current'].includes(latestByCourse.get(c.code)?.status))
    .map((c) => ({
      code: c.code,
      name: c.name,
      type: c.type,
      creditHours: c.creditHours,
      recommendedSemester:
        c.recommendedSemesters.find((s) => s.major === catalogueMajor)?.semester ?? null,
      prerequisites: c.prerequisites ?? [],
      offeringSeasons: c.offeringSeasons ?? [],
      // failed / unattended / not_taken (REQ-061 builds on this)
      status: latestByCourse.get(c.code)?.status ?? 'not_taken',
    }))
    .sort(
      (a, b) =>
        (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) ||
        a.code.localeCompare(b.code),
    );

  return {
    student: studentSummary(student),
    completedCourses,
    currentCourses,
    remainingCourses,
    remainingNote: catalogueMajor
      ? null
      : 'Remaining courses cannot be listed until the student has a declared major.',
    attendedYears: [...new Set(records.map((r) => r.academicYear))].sort().reverse(),
  };
}

// Pure: the transcript of one academic year, grouped by season. REQ-055.
export function buildTranscript(student, academicYear, records) {
  const sorted = [...records].sort(
    (a, b) => compareRecords(a, b) || a.courseCode.localeCompare(b.courseCode),
  );
  const terms = TERM_SEASONS.map((season) => ({
    season,
    results: sorted
      .filter((r) => r.season === season)
      .map((r) => ({
        courseCode: r.courseCode,
        courseName: r.courseName,
        creditHours: r.creditHours,
        sitting: r.sitting,
        status: r.status,
        grade: r.grade ?? null,
        gradePoint: r.gradePoint ?? null,
      })),
  })).filter((term) => term.results.length > 0);

  const summary = studentSummary(student);
  return {
    academicYear,
    student: {
      fullName: summary.fullName,
      studentId: summary.studentId,
      major: summary.major,
      currentSemester: summary.currentSemester,
    },
    terms,
  };
}

// Pure: REQ-061. A course is a mandatory candidate when its LATEST attempt is failed or unattended.
// Failed then passed in a makeup = completed; failed then retaken now (current) = in progress.
export function buildMandatoryCandidates(student, records) {
  const latestByCourse = new Map();
  for (const record of [...records].sort(compareRecords)) {
    latestByCourse.set(record.courseCode, record);
  }
  const courses = [...latestByCourse.values()]
    .filter((r) => ['failed', 'unattended'].includes(r.status))
    .sort((a, b) => compareRecords(a, b) || a.courseCode.localeCompare(b.courseCode))
    .map((r) => ({
      courseCode: r.courseCode,
      courseName: r.courseName,
      creditHours: r.creditHours,
      reason: r.status,
      academicYear: r.academicYear,
      season: r.season,
      sitting: r.sitting,
      grade: r.grade ?? null,
    }));
  return { student: studentSummary(student), courses };
}

// REQ-054
export async function getAcademicHistory(viewer, ref) {
  const student = await findViewableStudent(viewer, ref);
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];
  const [records, catalogue] = await Promise.all([
    AcademicRecord.find({ student: student._id }).lean(),
    catalogueMajor
      ? Course.find({ majors: catalogueMajor, type: { $in: ['core', 'huma'] } })
          .sort({ code: 1 })
          .lean()
      : [],
  ]);
  return buildAcademicHistory(student, records, catalogue);
}

// REQ-055 (and the data behind REQ-056)
export async function getTranscript(viewer, ref, academicYear) {
  const student = await findViewableStudent(viewer, ref);
  const records = await AcademicRecord.find({ student: student._id, academicYear }).lean();
  if (records.length === 0) {
    throw ApiError.notFound(`No results found for the academic year ${academicYear}`);
  }
  return buildTranscript(student, academicYear, records);
}

// REQ-061 (advisor and coordinator; the route blocks every other role)
export async function getMandatoryCandidates(viewer, ref) {
  const student = await findViewableStudent(viewer, ref);
  const records = await AcademicRecord.find({ student: student._id }).lean();
  return buildMandatoryCandidates(student, records);
}
