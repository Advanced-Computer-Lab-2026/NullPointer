// Academic history for the seeded advising students (REQ-054/055/056), built from the 03 catalogue.
// Every advising student passed the core and huma courses of their major before their current
// semester and is taking those of the current one. Some get a failed course (with or without a
// first-makeup pass) so the transcript has makeup rows. Safe to run twice: students with records are skipped.
// It also sets Student.completedHours from the passed courses.
import Course from '../src/models/Course.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import { COURSE_CODE_REGEX, MAJOR_TO_CATALOGUE, ROLES } from '../src/config/constants.js';
import { studentAccounts } from './01-users.seed.js';

// GUC scale: lower grade points are better.
const GRADES = [
  ['A+', 0.7],
  ['A', 1.0],
  ['A-', 1.3],
  ['B+', 1.7],
  ['B', 2.0],
  ['B-', 2.3],
  ['C+', 2.7],
  ['C', 3.0],
  ['C-', 3.3],
  ['D+', 3.7],
  ['D', 4.0],
];
const CURRENT_WINTER_START = 2026; // the seeded term is Winter 2026/2027

// The term `back` terms before Winter 2026/2027 (terms alternate Winter, Spring).
export function termBack(back) {
  const index = CURRENT_WINTER_START * 2 - back;
  const year = Math.floor(index / 2);
  return { academicYear: `${year}/${year + 1}`, season: index % 2 === 0 ? 'Winter' : 'Spring' };
}

// Pure: the record rows of one seeded student.
export function recordsForStudent({ major, currentSemester }, studentIndex, courses) {
  const catalogueMajor = MAJOR_TO_CATALOGUE[major];
  const planned = courses
    .filter((c) => ['core', 'huma'].includes(c.type) && c.majors.includes(catalogueMajor))
    .map((course) => ({
      course,
      semester: course.recommendedSemesters.find((s) => s.major === catalogueMajor)?.semester,
    }))
    .filter((p) => p.semester && p.semester <= currentSemester);

  const records = planned.map(({ course, semester }, i) => {
    const base = {
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      sitting: 'regular',
    };
    if (semester === currentSemester) return { ...base, ...termBack(0), status: 'current' };
    const [grade, gradePoint] = GRADES[(i * 3 + studentIndex) % GRADES.length];
    return {
      ...base,
      ...termBack(currentSemester - semester),
      status: 'passed',
      grade,
      gradePoint,
    };
  });

  const lastPassed = records.filter((r) => r.status === 'passed').at(-1);
  if (lastPassed && studentIndex % 3 === 0) {
    // Failed the regular sitting, passed the first makeup.
    const { course, courseCode, courseName, creditHours, academicYear, season } = lastPassed;
    Object.assign(lastPassed, { status: 'failed', grade: 'F', gradePoint: 5 });
    records.push({
      course,
      courseCode,
      courseName,
      creditHours,
      academicYear,
      season,
      sitting: 'first_makeup',
      status: 'passed',
      grade: 'C',
      gradePoint: 3,
    });
  } else if (lastPassed && studentIndex === 2) {
    // Failed and not yet repeated: shows up under remaining courses.
    Object.assign(lastPassed, { status: 'failed', grade: 'F', gradePoint: 5 });
  }
  return records;
}

export default async function seed() {
  // A record needs a valid course code (letters, a space, 3-4 digits). A catalogue course with an older code
  // (for example two digits) cannot be copied into a record, so it is left out instead of stopping the seed.
  const courses = (await Course.find().sort({ code: 1 }).lean()).filter((course) =>
    COURSE_CODE_REGEX.test(course.code),
  );
  if (courses.length === 0) {
    console.log('  academic records: no catalogue courses found (run 03-courses first)');
    return;
  }
  const advising = studentAccounts.filter((a) => a.role === ROLES.ADVISING_STUDENT);
  let created = 0;
  for (const [index, account] of advising.entries()) {
    const user = await User.findOne({ email: account.email });
    const student = user && (await Student.findOne({ user: user._id }));
    if (!student || (await AcademicRecord.exists({ student: student._id }))) continue;
    const records = recordsForStudent(account, index, courses);
    if (records.length === 0) continue;
    await AcademicRecord.insertMany(records.map((r) => ({ ...r, student: student._id })));
    const completedHours = records
      .filter((r) => r.status === 'passed')
      .reduce((sum, r) => sum + r.creditHours, 0);
    await Student.updateOne({ _id: student._id }, { $set: { completedHours } });
    created += records.length;
  }
  console.log(`  academic records: ${created} created`);
}
