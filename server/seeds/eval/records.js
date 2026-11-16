// Academic history of the evaluation advising students (REQ-054/055/056/061). Pure: no database.
// Each student passed every core and huma course of their major's earlier semesters (one semester per
// term, going back from the evaluation term), unless `events` says otherwise. A student past semester 8 also passed
// the bachelor project (the curriculum's whole semester 8). GPA, standing, completed hours and advising reasons are
// CALCULATED from these records, so the profile, the lists and the history always agree.
//
// The courses of the term being advised are NOT in the history: a student is "taking a course now" only once the
// schedule of that term is final. currentRowsFor() builds those rows, and the seed adds them for the students whose
// schedule is processed. (With `current` rows for everybody, no advisor could add a student's own semester courses to
// a draft: the eligible list of REQ-070 leaves out the courses a student is taking now.)
import { ADVISING_REASONS, SITTINGS, TERM_SEASONS } from '../../src/config/constants.js';
import { cohortCourses, evalCourses, projectCourses } from './curriculum.js';
import { evalTerm } from './data.js';

const [PROBATION, FAILED_IN_SEASON, UNATTENDED, , TRANSFER] = ADVISING_REASONS;

// GUC scale: lower is better. The team's standing rule: GPA 3.7 or worse = Probation.
export const PROBATION_GPA = 3.7;
const POINTS = {
  'A+': 0.7,
  A: 1.0,
  'A-': 1.3,
  'B+': 1.7,
  B: 2.0,
  'B-': 2.3,
  'C+': 2.7,
  C: 3.0,
  'C-': 3.3,
  'D+': 3.7,
  D: 4.0,
  F: 5.0,
};
const PROFILES = {
  strong: ['A', 'A-', 'B+', 'A+', 'A-', 'B'],
  average: ['B', 'C+', 'B-', 'B+', 'C', 'B'],
  weak: ['D', 'D+', 'D', 'C-', 'D', 'D+'],
};

// The term `back` terms before the evaluation term (Winter and Spring alternate; Summer is extra).
export function termBack(back) {
  const startYear = Number(evalTerm.academicYear.slice(0, 4));
  const index = startYear * 2 + (evalTerm.season === 'Winter' ? 0 : 1) - back;
  const year = Math.floor(index / 2);
  return { academicYear: `${year}/${year + 1}`, season: index % 2 === 0 ? 'Winter' : 'Spring' };
}

const graded = (base, sitting, grade) => ({
  ...base,
  sitting,
  status: grade === 'F' ? 'failed' : 'passed',
  grade,
  gradePoint: POINTS[grade],
});

// The record rows of one student: [{ courseCode, courseName, creditHours, academicYear, season, sitting, status, grade?, gradePoint? }].
export function recordsFor(student) {
  const grades = PROFILES[student.profile];
  const unknown = Object.keys(student.events).filter(
    (code) =>
      !Array.from({ length: student.currentSemester - 1 }, (_, i) => i + 1).some((s) =>
        cohortCourses(student.major, s).some((c) => c.code === code),
      ),
  );
  if (unknown.length)
    throw new Error(`${student.fullName}: event course(s) not in an earlier semester: ${unknown}`);

  const rows = [];
  let n = 0;
  for (let semester = 1; semester < student.currentSemester; semester += 1) {
    const term = termBack(student.currentSemester - semester);
    // The curriculum's semester 8 is the bachelor project.
    const courses = semester === 8 ? projectCourses : cohortCourses(student.major, semester);
    for (const course of courses) {
      const base = {
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        ...term,
      };
      const grade = grades[n % grades.length];
      n += 1;
      switch (student.events[course.code]) {
        case 'failed':
          rows.push(graded(base, 'regular', 'F'));
          break;
        case 'unattended':
          rows.push({ ...base, sitting: 'regular', status: 'unattended' });
          break;
        case 'first_makeup':
          rows.push(graded(base, 'regular', 'F'), graded(base, 'first_makeup', 'C'));
          break;
        case 'second_makeup':
          rows.push(
            graded(base, 'regular', 'F'),
            graded(base, 'first_makeup', 'F'),
            graded(base, 'second_makeup', 'C-'),
          );
          break;
        case 'summer':
          if (term.season !== 'Spring')
            throw new Error(
              `${student.fullName}: ${course.code} summer repeat needs a Spring course`,
            );
          rows.push(
            graded(base, 'regular', 'F'),
            graded({ ...base, season: 'Summer' }, 'regular', 'C+'),
          );
          break;
        default:
          rows.push(graded(base, 'regular', grade));
      }
    }
  }
  return rows;
}

// The `current` rows of a student whose schedule for the evaluation term is final: one per course code.
export function currentRowsFor(codes) {
  return codes.map((code) => {
    const course = evalCourses.find((c) => c.code === code);
    if (!course) throw new Error(`${code} is not in the evaluation catalogue`);
    return {
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      ...termBack(0),
      sitting: 'regular',
      status: 'current',
    };
  });
}

const order = (r) => [r.academicYear, TERM_SEASONS.indexOf(r.season), SITTINGS.indexOf(r.sitting)];
const compare = (a, b) => {
  const [x, y] = [order(a), order(b)];
  return x[0].localeCompare(y[0]) || x[1] - y[1] || x[2] - y[2];
};

// GPA (credit-hour weighted, latest graded attempt of each course), completed hours, standing and reasons.
export function summarize(student, rows) {
  const latest = new Map();
  for (const row of [...rows].sort(compare)) latest.set(row.courseCode, row);
  const gradedLatest = [...latest.values()].filter((r) => typeof r.gradePoint === 'number');
  const hours = gradedLatest.reduce((sum, r) => sum + r.creditHours, 0);
  const gpa = hours
    ? Math.round(
        (gradedLatest.reduce((sum, r) => sum + r.gradePoint * r.creditHours, 0) / hours) * 100,
      ) / 100
    : undefined;
  const completedHours = [...latest.values()]
    .filter((r) => r.status === 'passed')
    .reduce((sum, r) => sum + r.creditHours, 0);
  const academicStanding =
    gpa !== undefined && gpa >= PROBATION_GPA ? 'Probation' : 'Good Academic Standing';

  // Failed regular attempts per term (year + season): more than two in one season is an advising reason.
  const failsPerSeason = new Map();
  rows
    .filter((r) => r.status === 'failed' && r.sitting === 'regular')
    .forEach((r) =>
      failsPerSeason.set(
        `${r.academicYear} ${r.season}`,
        (failsPerSeason.get(`${r.academicYear} ${r.season}`) ?? 0) + 1,
      ),
    );

  const advisingReasons = [];
  if (academicStanding === 'Probation') advisingReasons.push(PROBATION);
  if ([...failsPerSeason.values()].some((count) => count > 2))
    advisingReasons.push(FAILED_IN_SEASON);
  if ([...latest.values()].some((r) => r.status === 'unattended')) advisingReasons.push(UNATTENDED);
  if (student.transfer) advisingReasons.push(TRANSFER);
  return { gpa, completedHours, academicStanding, advisingReasons };
}
