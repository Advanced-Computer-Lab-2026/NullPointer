// Demo data for REQ-103 and REQ-104 (create and update a graduation plan): students in different semesters and seasons.
// Log in as advisor1@guc.edu.eg (Hana Adel); every student belongs to her, and any advisor can plan for any of them.
// Password: SEED_PASSWORD.
//
// The advisor puts remaining courses in the student's REMAINING terms by hand; the server only checks the choice
// (server/src/services/graduationPlan.service.js, graduationPlanSave.service.js and graduationPlanRules.js):
//   - the remaining terms run from the semester after the student's current one up to semester 10: Winter for an odd
//     semester, Spring and then Summer for an even one. This year's Summer of the current semester is included only
//     when the current season is Spring and the semester is even;
//   - the current season is the season of the LATEST academic term of the database, not of the student;
//   - a Winter or Spring term is limited to the allowance of its own semester (allowedCreditHours: 18 on probation,
//     GPA 3.7+); a Summer holds 10 hours, and 12 in semesters 9 and 10;
//   - a course may only be placed in a season it is offered in, and after its prerequisites (passed, or placed in an
//     EARLIER term). Saving does not need every course to be placed.
//
// The data is built from the catalogue that is IN THE DATABASE (the evaluation curriculum from `npm run seed:eval`, or the
// small catalogue of seed 03): each student has passed every CSEN core and humanities course of the earlier semesters,
// is taking those of the current semester now, and has NOT yet taken the later ones. On top of that:
//
// | studentId | Name          | Sem | Left to plan (besides the later semesters)      | What to try on the plan page                                                   |
// | --------- | ------------- | --- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
// | 67-10001  | Laila Mansour | 8   | CSEN 6711 to 6714 (Winter-only, 4 h each)        | OK: 6711 to 6713 in Winter 9; the exit exam covers the failed CSEN 6714        |
// | 67-10002  | Reem Shaker   | 8   | CSEN 6801 Bachelor Project (20 hours)            | 400 in every term: "... above its limit of 18 credit hours" (12 in Summer 10)  |
// | 67-10003  | Hossam Ragab  | 8   | CSEN 6711 to 6714 (Winter-only), all failed      | 400: "CSEN 6714 is not offered in Spring" (or Summer); Winter 9 is the only fit |
//
// Why each one behaves that way:
//   67-10001  The four Winter-only courses are 16 hours and fit in Winter 9. CSEN 6714 is failed and has an APPROVED exit
//             exam, which will let it stay unplaced when the plan is completed. The same student without it is 67-10003.
//   67-10002  On probation (every course passed with D grades, GPA 3.7 or more) Winter and Spring hold 18 hours and a
//             Summer of the graduation year 12, so the 20-hour project is above the limit of every term.
//   67-10003  The four Winter-only courses are all failed, with no exit exam: they can only go in Winter 9, because
//             Spring 10 and Summer 10 are not seasons they are offered in.
//
// The students 67-10004 to 67-10008 show the terms of other semesters and seasons (see PLAN_TERM_STUDENTS below).
// 67-10009 to 67-10011 are in Winter now, one special case each: probation only (67-10009), one rejected and one
// approved exit exam (67-10010) and approved extra hours (67-10011). 67-10012 has a course with two prerequisites that are both still to
// be taken (CSEN 6733 needs CSEN 6731 and 6732). 67-10013 has no remaining course at all. 67-10014 has approved extra hours and an
// exit exam for a course (CSEN 6751) that another remaining course (CSEN 6752) needs.
//
// server/tests/graduation-plan-seed.test.js checks these outcomes on both catalogues with the real service rules.
//
// Scenario courses added (all core and CSEN, prerequisite CSEN 301; no existing course is changed):
//   CSEN 6711 Software Quality Assurance        Winter only   4 h   recommended semester 5
//   CSEN 6712 Computer Graphics Basics          Winter only   4 h   recommended semester 5
//   CSEN 6713 Advanced Computer Networks        Winter only   4 h   recommended semester 7
//   CSEN 6714 Information Security Fundamentals Winter only   4 h   recommended semester 7
//   CSEN 6721 Software Project Management       every season  7 h   recommended semester 8
//   CSEN 6722 Cloud Computing Basics            every season  7 h   recommended semester 8
//   CSEN 6731 Discrete Structures II            every season  4 h   recommended semester 7
//   CSEN 6732 Probability and Statistics II     every season  4 h   recommended semester 7
//   CSEN 6733 Applied Machine Learning          every season  4 h   recommended semester 8, needs CSEN 6731 AND 6732
//   CSEN 6751 Software Security                 every season  4 h   recommended semester 7
//   CSEN 6752 Secure Systems Project            every season  4 h   recommended semester 8, needs CSEN 6751
//   CSEN 6801 Bachelor Project                  every season  20 h  recommended semester 8 (replaces the catalogue one)
// NOTE: a core catalogue course is part of the remaining courses of EVERY CS student, so other CS students see the
// scenario courses as remaining until the cleanup removes them.
//
// Consistency rules the seed follows (checked by the test):
//   - GPA is computed from the grades (credit-weighted grade points, GUC scale: lower is better, F = 5); the standing is
//     Probation when it is 3.7 or higher, like seed 01. completedHours is the sum of the passed courses' hours.
//   - a course is passed, failed or current only after its prerequisites were passed in an EARLIER term (a prerequisite
//     outside the CSEN catalogue, such as DMET 301 in the small catalogue, gets a passed record of its own);
//   - a record's season is always one the course is offered in; courses that are "current" are in Winter 2026/2027.
//
// Exit exams (REQ-108, 109; one APPROVED request per student at most): approved for 67-10001 and 67-10014; 67-10006 has a PENDING request for the Coordinator's "Exit exam requests" page, 67-10008 a REJECTED one (the
// plan page shows the note), 67-10010 one rejected and one approved. 67-10003 has failed courses and no request, so the
// advisor can send one from the Advising Student page. Submitted plans for the Coordinator's decision (REQ-113) are in
// seed 20; here the advisor submits one in the app.
//
// Safe to run twice, and every run RESETS the demo: courses, accounts and records are updated to the values here (upsert
// by code, e-mail, student ID and the record's unique key), and the graduation plans and exit exam requests of the
// fourteen 67-1 students are deleted and created again as in the table (also the ones made while trying the demo). Only
// the fourteen 67-1 students, the twelve scenario courses, their plans, exit exam and extra-hours requests and the demo
// academic terms are touched.
//
// Opt-in: `npm run seed` SKIPS this seed. Its scenario courses are core CSEN courses (every CS student would see them
// as remaining) and its demo Winter 2027/2028 term becomes the latest term for every feature, so it only runs on its own:
//   node seeds/14-graduation-plan-demo.seed.js              runs ONLY this one (from the server folder, after npm run seed)
//   node seeds/14-graduation-plan-demo.seed.js --cleanup    removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import {
  ADVISING_REASONS,
  EXIT_EXAM_STATUS,
  ROLES,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import { academicTermsOf } from '../src/services/graduationPlan.service.js';
import { remainingTerms } from '../src/services/graduationPlanRules.js';
import {
  createExtraHoursRequest,
  ensurePlanTermDoc,
  removePlanTermDocs,
} from './planExtraHours.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import Offering from '../src/models/Offering.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';
import { staffAccounts } from './01-users.seed.js';
import { termBack } from './05-academic-records.seed.js';
import { courses as catalogueCourses } from './03-courses.seed.js';

// ---------- courses ----------

const EVERY_SEASON = ['Winter', 'Spring', 'Summer'];
const WINTER_ONLY = ['Winter'];

// A scenario course: core, CSEN, prerequisite CSEN 301 (it exists in the evaluation curriculum and in seed 03).
const scenarioCourse = ({
  code,
  name,
  offeringSeasons,
  semester,
  lecture,
  tutorial,
  lab,
  prerequisites = ['CSEN 301'],
}) => ({
  code,
  name,
  creditHours: lecture + tutorial + lab,
  lectureHours: lecture,
  tutorialHours: tutorial,
  labHours: lab,
  type: 'core',
  majors: ['CSEN'],
  recommendedSemesters: [{ major: 'CSEN', semester }],
  offeringSeasons,
  prerequisites,
});

// Four Winter-only courses of 4 hours (2 + 1 + 1). A student of semester 8 has Winter 9 ahead (24 hours, 18 on
// probation), so all four fit in it (16 hours) unless the semester 9 courses of the curriculum take its room.
const winterOnly = (code, name, semester) =>
  scenarioCourse({
    code,
    name,
    offeringSeasons: WINTER_ONLY,
    semester,
    lecture: 2,
    tutorial: 1,
    lab: 1,
  });

// Two courses of 7 hours (3 + 2 + 2, like CSEN 301) offered in every season, recommended in semester 8: a student who is
// behind has them left to plan, and two of them break the 10-hour limit of a Summer.
const everySeason = (code, name) =>
  scenarioCourse({
    code,
    name,
    offeringSeasons: EVERY_SEASON,
    semester: 8,
    lecture: 3,
    tutorial: 2,
    lab: 2,
  });

// Three courses of 4 hours (2 + 1 + 1) offered in every season, for the prerequisite demo (67-10012): CSEN 6731 and
// 6732 are recommended in semester 7, and CSEN 6733 (semester 8) needs BOTH of them. A student who has all three left
// must put 6731 and 6732 in terms before the term of 6733.
const prerequisiteCourse = (code, name, semester, prerequisites) =>
  scenarioCourse({
    code,
    name,
    offeringSeasons: EVERY_SEASON,
    semester,
    lecture: 2,
    tutorial: 1,
    lab: 1,
    prerequisites,
  });

export const SCENARIO_COURSES = [
  winterOnly('CSEN 6711', 'Software Quality Assurance', 5),
  winterOnly('CSEN 6712', 'Computer Graphics Basics', 5),
  winterOnly('CSEN 6713', 'Advanced Computer Networks', 7),
  winterOnly('CSEN 6714', 'Information Security Fundamentals', 7),
  everySeason('CSEN 6721', 'Software Project Management'),
  everySeason('CSEN 6722', 'Cloud Computing Basics'),
  prerequisiteCourse('CSEN 6731', 'Discrete Structures II', 7, ['CSEN 301']),
  prerequisiteCourse('CSEN 6732', 'Probability and Statistics II', 7, ['CSEN 301']),
  prerequisiteCourse('CSEN 6733', 'Applied Machine Learning', 8, ['CSEN 6731', 'CSEN 6732']),
  // For 67-10014: CSEN 6751 is failed and covered by an exit exam, and CSEN 6752 needs it.
  prerequisiteCourse('CSEN 6751', 'Software Security', 7, ['CSEN 301']),
  prerequisiteCourse('CSEN 6752', 'Secure Systems Project', 8, ['CSEN 6751']),
  // 20 hours: more than a probation term (18), less than a normal one (24).
  // REQ-060: both catalogues also have CSEN 6801 (Winter and Spring, both majors); this demo replaces it with its
  // all-season CSEN version while it runs, and its cleanup leaves the catalogue course alone.
  scenarioCourse({
    code: 'CSEN 6801',
    name: 'Bachelor Project',
    offeringSeasons: EVERY_SEASON,
    semester: 8,
    lecture: 2,
    tutorial: 0,
    lab: 18,
  }),
];

// ---------- students ----------

// `overrides` change one course of the natural history (earlier semesters passed, this semester current, later ones not
// taken): 'failed', 'unattended' or 'remaining' (not taken although its semester is past). `grades` picks the grade set
// of the passed courses (weak grades make the probation GPA of 67-10002).
export const GRADUATION_PLAN_STUDENTS = [
  {
    studentId: '67-10001',
    fullName: 'Laila Mansour',
    email: 'laila.mansour@student.guc.edu.eg',
    currentSemester: 8,
    grades: 'good',
    scenario:
      'GOOD, with an exit exam: four Winter-only courses (16 hours) for Winter 9 and the exit exam covers the failed one',
    // CSEN 6711, 6712 and 6713 were registered and never attended; CSEN 6714 was failed.
    overrides: {
      'CSEN 6711': 'unattended',
      'CSEN 6712': 'unattended',
      'CSEN 6713': 'unattended',
      'CSEN 6714': 'failed',
    },
    // The approved request that makes the plan possible: it covers exactly the one failed remaining course.
    exitExam: {
      courseCode: 'CSEN 6714',
      reason: 'Failed the course once; the exit exam is the last step to graduate.',
    },
  },
  {
    studentId: '67-10002',
    fullName: 'Reem Shaker',
    email: 'reem.shaker@student.guc.edu.eg',
    currentSemester: 8,
    grades: 'weak',
    scenario:
      'REFUSED, hours: probation (18 hours in Winter 9 and Spring 10, 12 in Summer 10), and the 20-hour Bachelor Project is above all of them',
    overrides: { 'CSEN 6801': 'remaining' },
  },
  {
    studentId: '67-10003',
    fullName: 'Hossam Ragab',
    email: 'hossam.ragab@student.guc.edu.eg',
    currentSemester: 8,
    grades: 'good',
    scenario:
      'REFUSED, season: four failed Winter-only courses, only Winter 9 is a Winter ahead; Spring 10 and Summer 10 refuse them, no exit exam',
    overrides: {
      'CSEN 6711': 'failed',
      'CSEN 6712': 'failed',
      'CSEN 6713': 'failed',
      'CSEN 6714': 'failed',
    },
  },
];

// Advising students in EVEN semesters, which are Spring semesters: the latest academic term of the database is Spring
// 2026/2027, and the plan treats the student as being in Spring now. Their history is the natural one: the earlier
// semesters passed, this semester's courses current (in Spring 2026/2027), the later semesters still to plan. So the plan
// offers each of them the Summer of their own semester first:
//   67-10004  semester 4   Summer 4, Winter 5, Spring 6, Summer 6, Winter 7, Spring 8, Summer 8, Winter 9, Spring 10, Summer 10
//   67-10005  semester 6   Summer 6, Winter 7, Spring 8, Summer 8, Winter 9, Spring 10, Summer 10
//   67-10006  semester 8   Summer 8, Winter 9, Spring 10, Summer 10
export const PLAN_TERM_STUDENTS = [
  {
    studentId: '67-10004',
    fullName: 'Nadine Habib',
    email: 'nadine.habib@student.guc.edu.eg',
    currentSemester: 4,
    currentSeason: 'Spring',
    grades: 'good',
    scenario: 'Spring of semester 4: the plan starts with Summer 4 and has 10 terms',
  },
  {
    studentId: '67-10005',
    fullName: 'Youssef Emad',
    email: 'youssef.emad@student.guc.edu.eg',
    currentSemester: 6,
    currentSeason: 'Spring',
    grades: 'good',
    scenario: 'Spring of semester 6: the plan starts with Summer 6 and has 7 terms',
  },
  {
    studentId: '67-10006',
    fullName: 'Mariam Wael',
    email: 'mariam.wael@student.guc.edu.eg',
    currentSemester: 8,
    currentSeason: 'Spring',
    grades: 'good',
    // The catalogue ends at semester 8, so nothing is left to plan by default. She is behind instead: she failed CSEN 702
    // (Winter only), never took CSEN 703 (Winter only) and has not taken CSEN 6721 and 6722 (7 hours each, every season).
    overrides: {
      'CSEN 702': 'failed',
      'CSEN 703': 'remaining',
      'CSEN 6721': 'remaining',
      'CSEN 6722': 'remaining',
    },
    // REQ-109 demo: a PENDING exit exam request for her one failed course, for the Coordinator to approve or reject on
    // the "Exit exam requests" page. Until it is approved, CSEN 702 needs a term like every other course.
    exitExams: [
      {
        courseCode: 'CSEN 702',
        status: EXIT_EXAM_STATUS.PENDING,
        reason: 'CSEN 702 is offered only in Winter; she asks to cover it with an exit exam instead.',
      },
    ],
    scenario:
      'Spring of semester 8: the plan starts with Summer 8 and has 4 terms; CSEN 702, 703, 6721 and 6722 are left (two 7-hour courses in Summer 8 break its 10-hour limit). A PENDING exit exam request for CSEN 702 waits for the Coordinator',
  },
  // In Winter now (no currentSeason): an odd semester, so no Summer follows this semester and the plan starts with Spring 8.
  //   67-10007  semester 7   Spring 8, Summer 8, Winter 9, Spring 10, Summer 10
  {
    studentId: '67-10007',
    fullName: 'Omar Sherif',
    email: 'omar.sherif@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    scenario:
      'Winter of semester 7: the plan starts with Spring 8 and has 5 terms; CSEN 6721, 6722 and the 20-hour Bachelor Project (CSEN 6801) are left',
  },
  // In Summer of semester 8: the Spring semester 8 is over (its courses are passed) and she takes the all-season
  // Bachelor Project in Summer. No Summer 8 is left to plan, so the plan starts with Winter 9.
  //   67-10008  semester 8, Summer   Winter 9, Spring 10, Summer 10
  {
    studentId: '67-10008',
    fullName: 'Salma Khaled',
    email: 'salma.khaled@student.guc.edu.eg',
    currentSemester: 8,
    currentSeason: 'Summer',
    grades: 'good',
    // Behind, like 67-10006: she failed CSEN 702 (Winter only), never took CSEN 703 (Winter only), and has not taken
    // CSEN 6721 and 6722 (7 hours each, every season). The 20-hour Bachelor Project is her Summer course.
    overrides: {
      'CSEN 6801': 'current',
      'CSEN 702': 'failed',
      'CSEN 703': 'remaining',
      'CSEN 6721': 'remaining',
      'CSEN 6722': 'remaining',
    },
    // REQ-109 demo: her exit exam request for CSEN 702 was REJECTED, so the plan page shows the Coordinator's note and
    // asks to place the course in a term.
    exitExams: [
      {
        courseCode: 'CSEN 702',
        status: EXIT_EXAM_STATUS.REJECTED,
        reason: 'She failed CSEN 702 and would rather not repeat it.',
        responseNote: 'Rejected: CSEN 702 is offered in Winter 9, so place it in that term.',
      },
    ],
    scenario:
      'Summer of semester 8: the plan starts with Winter 9 and has 3 terms; CSEN 702, 703, 6721 and 6722 are left. Her exit exam request for CSEN 702 was REJECTED: the plan page shows the note and CSEN 702 needs a term',
  },
  // Three students in Winter now (odd semesters, like 67-10007), one special case each:
  //   67-10009  semester 7  on probation only      Spring 8 (18 h), Summer 8 (10 h), Winter 9 (18 h), Spring 10 (18 h), Summer 10 (12 h)
  //   67-10010  semester 7  one rejected and one approved exit exam   Spring 8, Summer 8, Winter 9, Spring 10, Summer 10
  //   67-10011  semester 9  approved extra hours    Spring 10 (24 + 3 = 27 h), Summer 10 (12 h)
  {
    studentId: '67-10009',
    fullName: 'Tarek Fouad',
    email: 'tarek.fouad@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'weak',
    scenario:
      'Winter of semester 7, on probation (GPA 3.7 or more) and nothing else: Winter and Spring terms hold 18 hours, so the 20-hour Bachelor Project (CSEN 6801) is above the limit; CSEN 6721, 6722 and 6801 are left',
  },
  {
    studentId: '67-10010',
    fullName: 'Dina Samir',
    email: 'dina.samir@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    // Two failed courses (semester 5, so their prerequisites were passed long before). A student has at most ONE
    // approved exit exam (REQ-109): the request for CSEN 6711 was rejected, the later one for CSEN 6712 approved. So
    // CSEN 6711 needs a term and only CSEN 6712 may stay without one.
    overrides: { 'CSEN 6711': 'failed', 'CSEN 6712': 'failed' },
    exitExams: [
      {
        courseCode: 'CSEN 6711',
        status: EXIT_EXAM_STATUS.REJECTED,
        reason: 'Failed the course once; the exit exam is a way to finish it.',
        responseNote: 'Rejected: CSEN 6711 is offered in Winter 9, so place it in that term.',
        decidedOn: '2026-10-14T12:00:00+03:00',
      },
      {
        courseCode: 'CSEN 6712',
        reason: 'Failed the course once; asked after the request for CSEN 6711 was rejected.',
        decidedOn: '2026-10-20T12:00:00+03:00',
      },
    ],
    scenario:
      'Winter of semester 7 with two failed courses: the exit exam for CSEN 6711 was REJECTED (place it in a term), the one for CSEN 6712 APPROVED (it may stay without a term)',
  },
  {
    studentId: '67-10011',
    fullName: 'Hany Adel',
    email: 'hany.adel@student.guc.edu.eg',
    currentSemester: 9,
    grades: 'good',
    // Behind on semester 8: CSEN 6721, 6722 and the Bachelor Project are left (7 + 7 + 20 hours).
    overrides: { 'CSEN 6721': 'remaining', 'CSEN 6722': 'remaining', 'CSEN 6801': 'remaining' },
    // An APPROVED extra-hours request for the last year: its hours are added to the first remaining term (Spring 10).
    extraHours: { hours: 3 },
    scenario:
      'Winter of semester 9 with 3 approved extra hours: Spring 10 holds 24 + 3 = 27 hours, just enough for the Bachelor Project and CSEN 6721 (20 + 7); CSEN 6722 goes in Summer 10',
  },
  // A course with TWO prerequisites, both still to be taken (Winter now, semester 7: Spring 8, Summer 8, Winter 9, ...).
  {
    studentId: '67-10012',
    fullName: 'Rana Mostafa',
    email: 'rana.mostafa@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    // CSEN 6731 and 6732 are not taken yet (recommended in semester 7), and CSEN 6733 (semester 8) needs both.
    overrides: { 'CSEN 6731': 'remaining', 'CSEN 6732': 'remaining' },
    scenario:
      'Winter of semester 7 with CSEN 6733 left, which needs CSEN 6731 AND CSEN 6732, both left too: they must be in earlier terms than 6733 (same term, or after it, is refused)',
  },
  // Nothing left: every course of the catalogue is passed (the catalogue has no core course beyond semester 8, and the
  // evaluation curriculum's semester 10 courses are being taken now), so the plan page says there is nothing to plan.
  {
    studentId: '67-10013',
    fullName: 'Hala Fawzy',
    email: 'hala.fawzy@student.guc.edu.eg',
    currentSemester: 10,
    grades: 'good',
    scenario:
      'Semester 10 with no remaining course: the plan page says "no remaining courses, so there is nothing to plan"',
  },
  // Approved extra hours AND an exit exam for a course that is a prerequisite of another remaining course.
  {
    studentId: '67-10014',
    fullName: 'Karim Ezzat',
    email: 'karim.ezzat@student.guc.edu.eg',
    currentSemester: 9,
    grades: 'good',
    // CSEN 6751 is failed (covered by the exit exam) and CSEN 6752, which needs it, is not taken yet.
    overrides: { 'CSEN 6751': 'failed', 'CSEN 6752': 'remaining' },
    exitExam: {
      courseCode: 'CSEN 6751',
      reason: 'Failed the course once; the exit exam is the last step to graduate.',
    },
    // An APPROVED extra-hours request for the last year: its hours are added to the first remaining term (Spring 10).
    extraHours: { hours: 4 },
    scenario:
      'Winter of semester 9 with 4 approved extra hours (Spring 10 holds 24 + 4 = 28) and an exit exam for CSEN 6751, which CSEN 6752 needs: CSEN 6751 stays without a term, so CSEN 6752 is refused ("needs CSEN 6751, which is not placed in an earlier term")',
  },
];

// ---------- records ----------

const GRADE_SETS = {
  // GUC scale: lower grade points are better.
  good: [
    ['A-', 1.3],
    ['B+', 1.7],
    ['B', 2.0],
    ['B-', 2.3],
    ['C+', 2.7],
  ],
  weak: [
    ['D+', 3.7],
    ['D', 4.0],
  ],
};
const FAILED_GRADE = ['F', 5];
const GOOD_STANDING = 'Good Academic Standing';

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (course) =>
  course.majors.includes('CSEN') && ['core', 'huma'].includes(course.type);

// The semester a course is recommended in (CSEN's, or the first one for a course of another major).
const semesterOf = (course) =>
  (course.recommendedSemesters.find((s) => s.major === 'CSEN') ?? course.recommendedSemesters[0])
    .semester;

// The term a course was taken in, `back` terms before Winter 2026/2027 (terms alternate Winter and Spring, like seed
// 05). If that season is not one the course is offered in, the attempt is moved one term earlier.
function termOf(course, back) {
  const term = termBack(back);
  if (course.offeringSeasons.includes(term.season)) return term;
  const earlier = termBack(back + 1);
  if (!course.offeringSeasons.includes(earlier.season)) {
    throw new Error(
      `${course.code} is offered in ${course.offeringSeasons.join(', ')} but not in ${term.season} or ${earlier.season}`,
    );
  }
  return earlier;
}

// The Summer a Summer student is in now: the Summer that follows Spring 2026/2027.
function summerTerm(course) {
  if (!course.offeringSeasons.includes('Summer')) {
    throw new Error(`${course.code} is not offered in Summer, so it cannot be taken now`);
  }
  return { academicYear: '2026/2027', season: 'Summer' };
}

const termKey = (row) =>
  `${row.academicYear}|${['Winter', 'Spring', 'Summer'].indexOf(row.season)}`;

// Pure: the AcademicRecord rows of one student (without the student and course ids), from the catalogue `courses`
// (every course, as the database holds it). Throws when the catalogue cannot give a consistent history.
export function recordRows(student, courses) {
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const status = new Map(); // course code -> passed | failed | unattended | current

  // A student in Spring or Summer now (`currentSeason`) has the semester before in Winter 2026/2027; every other
  // student is in Winter 2026/2027 now.
  const inSummer = student.currentSeason === 'Summer';
  const termShift = inSummer || student.currentSeason === 'Spring' ? 1 : 0;

  // 1. The natural history of the catalogue, then the scenario's changes.
  for (const course of courses.filter(inCatalogue)) {
    const forced = student.overrides?.[course.code];
    const semester = semesterOf(course);
    let value = null;
    if (forced) value = forced === 'remaining' ? null : forced;
    // A student in Summer has finished the Spring semester before it, so that semester's courses are passed too.
    else if (
      semester < student.currentSemester ||
      (inSummer && semester === student.currentSemester)
    ) {
      value = 'passed';
    } else if (semester === student.currentSemester) value = 'current';
    if (value) status.set(course.code, value);
  }

  // 2. A course is taken only after its prerequisites are passed. A prerequisite outside the CSEN catalogue (another
  // major's course) gets a passed record of its own; one inside it must already be passed.
  const queue = [...status.keys()];
  for (const code of queue) {
    for (const prerequisite of byCode.get(code).prerequisites) {
      const found = byCode.get(prerequisite);
      if (!found) throw new Error(`${code}: prerequisite ${prerequisite} is not in the catalogue`);
      if (!status.has(prerequisite) && !inCatalogue(found)) {
        status.set(prerequisite, 'passed');
        queue.push(prerequisite);
      } else if (status.get(prerequisite) !== 'passed') {
        throw new Error(
          `${student.fullName}: ${code} cannot be ${status.get(code)} because ${prerequisite} is not passed`,
        );
      }
    }
  }

  // 3. The rows, in curriculum order, with grades.
  const grades = GRADE_SETS[student.grades];
  const ordered = [...status.entries()]
    .map(([code, value]) => [byCode.get(code), value])
    .sort(([a], [b]) => semesterOf(a) - semesterOf(b) || a.code.localeCompare(b.code));

  let passedIndex = 0;
  const rows = ordered.map(([course, value]) => {
    // How many terms back: a Summer student's own semester is already over (0 back = Spring 2026/2027).
    const back =
      value === 'current'
        ? 0
        : Math.max(inSummer ? 0 : 1, student.currentSemester - semesterOf(course));
    const row = {
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      // Current courses: Spring 2026/2027 for a Spring student, Summer 2026/2027 (the Summer after that Spring) for a
      // Summer student, Winter 2026/2027 for everyone else. A Summer course must be offered in Summer.
      ...(value === 'current' && inSummer ? summerTerm(course) : termOf(course, back - termShift)),
      sitting: 'regular',
      status: value,
    };
    if (value === 'passed') {
      const [grade, gradePoint] = grades[passedIndex++ % grades.length];
      return { ...row, grade, gradePoint };
    }
    if (value === 'failed') return { ...row, grade: FAILED_GRADE[0], gradePoint: FAILED_GRADE[1] };
    return row;
  });

  // 4. Every prerequisite was passed in an EARLIER term.
  const passed = new Map(
    rows.filter((row) => row.status === 'passed').map((row) => [row.courseCode, row]),
  );
  for (const row of rows) {
    for (const prerequisite of byCode.get(row.courseCode).prerequisites) {
      if (termKey(passed.get(prerequisite)) >= termKey(row)) {
        throw new Error(
          `${student.fullName}: ${prerequisite} is not passed before ${row.courseCode}`,
        );
      }
    }
  }
  return rows;
}

// Pure: what the student document holds, from the records (so it always agrees with them).
export function studentFacts(student, courses) {
  const rows = recordRows(student, courses);
  const graded = rows.filter((row) => row.gradePoint !== undefined);
  const points = graded.reduce((sum, row) => sum + row.gradePoint * row.creditHours, 0);
  const hours = graded.reduce((sum, row) => sum + row.creditHours, 0);
  const gpa = Math.round((points / hours) * 100) / 100;
  const completedHours = rows
    .filter((row) => row.status === 'passed')
    .reduce((sum, row) => sum + row.creditHours, 0);
  // Same threshold as seed 01: GPA 3.7 or higher counts as probation.
  const academicStanding = gpa >= 3.7 ? 'Probation' : GOOD_STANDING;

  // The same rules as seed 05-advising-reasons, so the advising-student filter shows these students correctly.
  const [PROBATION, FAILED, UNATTENDED, , TRANSFER] = ADVISING_REASONS;
  const advisingReasons = [];
  if (academicStanding === 'Probation') advisingReasons.push(PROBATION);
  if (rows.some((row) => row.status === 'unattended')) advisingReasons.push(UNATTENDED);
  if (rows.some((row) => row.status === 'failed')) advisingReasons.push(FAILED);
  if (advisingReasons.length === 0) advisingReasons.push(TRANSFER);

  return { gpa, completedHours, academicStanding, advisingReasons };
}

// ---------- seeding ----------

// Creates the course, or updates an existing one (found by code, ignoring case) to these values, like seed 03.
// A hydrated document is saved so the cross-field hours validator sees the whole course.
// The plan takes the season "we are in now" from the LATEST academic term (the one with the newest start date). The
// database ends with Spring 2026/2027, so every student counted as being in Spring. This adds the term that really
// follows it, Winter 2027/2028, so the latest term is a Winter and the plan treats every student as being in Winter.
// An existing term is never changed: the term is only added when it is missing (unique on year + season).
export const DEMO_TERM = {
  academicYear: '2027/2028',
  season: 'Winter',
  termStart: new Date('2027-09-26T09:00:00+03:00'),
  termEnd: new Date('2028-01-30T17:00:00+03:00'),
  teachingStart: new Date('2027-09-29T09:00:00+03:00'),
  teachingEnd: new Date('2028-01-20T17:00:00+03:00'),
  advisingDeadline: new Date('2027-09-20T17:00:00+03:00'),
  swapDeadline: new Date('2027-10-15T17:00:00+03:00'),
};

// A Summer term that starts after the Winter above. The seed no longer adds it (the latest term is the Winter above, so
// the plan treats every student as being in Winter) and never removes it. Only `--cleanup` removes it, together with the
// Winter above, when no offering uses it.
export const DEMO_SUMMER_TERM = {
  academicYear: '2027/2028',
  season: 'Summer',
  termStart: new Date('2028-06-17T09:00:00+03:00'),
  termEnd: new Date('2028-08-26T17:00:00+03:00'),
  teachingStart: new Date('2028-06-20T09:00:00+03:00'),
  teachingEnd: new Date('2028-08-18T17:00:00+03:00'),
  advisingDeadline: new Date('2028-06-11T17:00:00+03:00'),
  swapDeadline: new Date('2028-07-05T17:00:00+03:00'),
};
export const DEMO_TERMS = [DEMO_TERM, DEMO_SUMMER_TERM];

// Adds the demo Winter term when it is missing, so it is the latest term. No other term is changed or removed: when a
// later term is already there (for example Summer 2027/2028), the plan uses that one and a warning says so.
// Returns what it added.
async function ensureTerms() {
  const added = [];
  const { academicYear, season } = DEMO_TERM;
  if (!(await Term.exists({ academicYear, season }))) {
    await Term.create(DEMO_TERM);
    added.push(`${season} ${academicYear}`);
  }

  const later = await Term.findOne({ termStart: { $gt: DEMO_TERM.termStart } })
    .sort({ termStart: -1 })
    .lean();
  if (later) {
    console.warn(
      `  warning: ${later.season} ${later.academicYear} starts after ${season} ${academicYear}, so the plan treats ` +
        `every student as being in ${later.season}. Remove that term yourself if the demo table above should apply.`,
    );
  }
  return added;
}

async function ensureCourse(data) {
  const existing = await Course.findOne({ code: data.code }).collation(CODE_COLLATION);
  if (existing) {
    existing.set(data);
    return existing.save();
  }
  return new Course(data).save();
}

// The student with this ID. A student that already exists keeps its ID and is updated to the values here.
async function ensureStudent(spec, facts, advisorUser) {
  const fields = {
    major: 'CS',
    currentSemester: spec.currentSemester,
    advisor: advisorUser._id,
    ...facts,
  };

  const existing = await Student.findOne({ studentId: spec.studentId });
  if (existing) {
    // updateOne, not save(): the password fields are select:false, so a loaded User would fail validation on save.
    await User.updateOne(
      { _id: existing.user },
      { $set: { email: spec.email, fullName: spec.fullName } },
    );
    await Student.updateOne({ _id: existing._id }, { $set: fields });
    return existing._id;
  }

  const user =
    (await User.findOne({ email: spec.email })) ??
    (await User.create({
      email: spec.email,
      fullName: spec.fullName,
      role: ROLES.ADVISING_STUDENT,
      password: env.seedPassword,
    }));
  const student = await Student.create({ user: user._id, studentId: spec.studentId, ...fields });
  return student._id;
}

// Opens the advisor assignment (history is append-only: another open one is closed, never deleted).
async function ensureAssignment(studentId, advisor, coordinator) {
  await AdvisorAssignment.updateMany(
    { student: studentId, unassignedAt: null, advisor: { $ne: advisor._id } },
    { $set: { unassignedAt: new Date() } },
  );
  const open = await AdvisorAssignment.exists({
    student: studentId,
    advisor: advisor._id,
    unassignedAt: null,
  });
  if (!open) {
    await AdvisorAssignment.create({
      student: studentId,
      advisor: advisor._id,
      assignedBy: coordinator._id,
    });
  }
}

// Writes the records of one student, updating the ones that exist, and removes records of this student that are no
// longer in the list (an earlier version of this seed).
async function ensureRecords(studentId, rows, courseIds) {
  for (const row of rows) {
    const { courseCode, academicYear, season, sitting, grade, gradePoint, ...rest } = row;
    const update = { $set: { ...rest, course: courseIds.get(courseCode) } };
    if (grade === undefined) {
      update.$unset = { grade: '', gradePoint: '' };
    } else {
      update.$set.grade = grade;
      update.$set.gradePoint = gradePoint;
    }
    await AcademicRecord.updateOne(
      { student: studentId, courseCode, academicYear, season, sitting },
      update,
      {
        upsert: true,
      },
    );
  }
  await AcademicRecord.deleteMany({
    student: studentId,
    $nor: rows.map(({ courseCode, academicYear, season, sitting }) => ({
      courseCode,
      academicYear,
      season,
      sitting,
    })),
  });
}

// One exit exam request of one student, as REQ-108 and REQ-109 make it: asked by the advisor two days before the
// decision, then approved (the default) or rejected by the Coordinator with a note, or still pending. The dates are kept
// (timestamps: false), so the Coordinator's list and the "latest request" read see them in this order.
const DAY = 24 * 60 * 60 * 1000;
async function ensureExitExam(
  studentId,
  advisorUser,
  coordinator,
  { courseCode, reason, decidedOn, status = EXIT_EXAM_STATUS.APPROVED, responseNote },
) {
  const decided = new Date(decidedOn ?? '2026-10-14T12:00:00+03:00');
  const asked = new Date(decided.getTime() - 2 * DAY);
  const pending = status === EXIT_EXAM_STATUS.PENDING;
  const note = pending ? '' : (responseNote ?? 'Approved: this is the only failed course left.');
  const history = [{ status: EXIT_EXAM_STATUS.PENDING, by: advisorUser._id, at: asked, note: reason }];
  if (!pending) history.push({ status, by: coordinator._id, at: decided, note });
  await ExitExamRequest.create(
    [
      {
        student: studentId,
        advisor: advisorUser._id,
        courseCode,
        reason,
        status,
        decidedBy: pending ? null : coordinator._id,
        decidedAt: pending ? null : decided,
        responseNote: note,
        history,
        createdAt: asked,
        updatedAt: pending ? asked : decided,
      },
    ],
    { timestamps: false },
  );
}

// Every run starts the demo students from the table at the top: their graduation plans and exit exam requests (also
// the ones made in the app while trying the demo, such as an accepted plan that closes the student) are removed first,
// then the seed's own requests are created again. Only the students of this seed are touched.
async function resetPlansAndExitExams(studentIds) {
  const plans = await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  const exams = await ExitExamRequest.deleteMany({ student: { $in: studentIds } });
  console.log(
    `  reset: ${plans.deletedCount} graduation plans and ${exams.deletedCount} exit exam requests of the demo students removed`,
  );
}

// The approved, PAID extra-hours request of one student (REQ-083 to 087): the Advisor asked for `hours` more hours and
// the Coordinator approved. The plan adds `hours` (the hours above the allowance) to the limit of the term the request is
// for: here the first term of the student's plan. Only approved requests that are paid or deferred count (see
// planExtraHours.js for the Term document of that plan term). The request is for a catalogue course of `hours` hours.
async function ensureExtraHours(studentId, student, advisorUser, coordinator, courses, { hours }) {
  const course = courses.find((c) => c.creditHours === hours && inCatalogue(c));
  if (!course)
    throw new Error(`Graduation plan demo: no ${hours}-hour course for the extra-hours request`);

  const latest = await Term.findOne().sort({ termStart: -1 }).lean();
  const planTerms = remainingTerms(student.currentSemester, latest.season);
  const [firstAcademicTerm] = academicTermsOf(planTerms, latest);
  const term = await ensurePlanTermDoc(firstAcademicTerm);

  await ExtraHoursRequest.deleteMany({ student: studentId });
  await createExtraHoursRequest({
    studentId,
    allowance: allowedCreditHours(student),
    term,
    course,
    advisorUser,
    coordinator,
    hoursAboveAllowance: hours,
    settlementStatus: SETTLEMENT_STATUS.PAID,
  });
}

// `npm run seed` (seeds/index.js) calls the default export: this seed is opt-in, so it only says how to run it.
export default async function seed() {
  console.log(
    '  skipped: the graduation plan demo is opt-in. Run `node seeds/14-graduation-plan-demo.seed.js` from the server folder.',
  );
}

// The demo itself: scenario courses, the demo Winter term, the 67-1 students and their requests.
export async function seedDemo() {
  // 1. What this seed needs from the earlier seeds (01 accounts, 02 advisors) and from the catalogue.
  const advisorEmail = staffAccounts.find(({ role }) => role === ROLES.ADVISOR).email;
  const advisorUser = await User.findOne({ email: advisorEmail });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!advisor || !coordinator) {
    throw new Error(
      'Graduation plan demo: run seeds 01-users and 02-advisors first (npm run seed runs them in order)',
    );
  }
  if (!(await Course.exists({ code: 'CSEN 301' }).collation(CODE_COLLATION))) {
    throw new Error(
      'Graduation plan demo: the catalogue has no CSEN 301 (run seed 03-courses or seed:eval first)',
    );
  }

  // 2. The scenario courses, then the whole catalogue as the database holds it.
  for (const data of SCENARIO_COURSES) await ensureCourse(data);
  const termsAdded = await ensureTerms();
  const latestTerm = await Term.findOne().sort({ termStart: -1 }).lean();
  console.log(
    `  academic terms: ${termsAdded.length ? `added ${termsAdded.join(', ')}` : 'demo terms already there'}; latest term (what the plan uses): ${latestTerm.season} ${latestTerm.academicYear}`,
  );
  const courses = await Course.find().lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  console.log(
    `  catalogue: ${courses.filter(inCatalogue).length} CSEN core and humanities courses (scenario courses included)`,
  );

  // 3. The students, their advisor and their academic history.
  const specs = [...GRADUATION_PLAN_STUDENTS, ...PLAN_TERM_STUDENTS];
  const studentIds = new Map();
  for (const spec of specs) {
    const facts = studentFacts(spec, courses);
    const studentId = await ensureStudent(spec, facts, advisorUser);
    studentIds.set(spec.studentId, studentId);
    await ensureAssignment(studentId, advisor, coordinator);
    await ensureRecords(studentId, recordRows(spec, courses), courseIds);
  }

  // 4. Their plans and exit exam requests start over, then each student gets the requests of the table.
  await resetPlansAndExitExams([...studentIds.values()]);
  for (const spec of specs) {
    const studentId = studentIds.get(spec.studentId);
    const facts = studentFacts(spec, courses);
    if (spec.exitExam) await ensureExitExam(studentId, advisorUser, coordinator, spec.exitExam);
    for (const exam of spec.exitExams ?? []) {
      await ensureExitExam(studentId, advisorUser, coordinator, exam);
    }
    if (spec.extraHours) {
      const student = { currentSemester: spec.currentSemester, gpa: facts.gpa };
      await ensureExtraHours(
        studentId,
        student,
        advisorUser,
        coordinator,
        courses,
        spec.extraHours,
      );
    }
  }

  // 5. What to try, as in the table at the top of this file.
  console.log(
    `  graduation plan demo: ${SCENARIO_COURSES.length} courses and ${specs.length} students ensured`,
  );
  console.log(`  Log in as ${advisorEmail} (password: SEED_PASSWORD) and create a plan for:`);
  for (const spec of specs) {
    const { gpa, academicStanding } = studentFacts(spec, courses);
    console.log(
      `    ${spec.studentId}  ${spec.fullName}  semester ${spec.currentSemester}, GPA ${gpa} (${academicStanding})`,
    );
    console.log(`        ${spec.scenario}`);
  }
}

// Removes ONLY what this seed made: the 67- students with their accounts, records, advisor assignments, exit exam
// requests and graduation plans, then the scenario courses (a course that another record still uses is kept).
export async function cleanup() {
  const students = await Student.find({ studentId: /^67-/ }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  const plans = await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  const exams = await ExitExamRequest.deleteMany({ student: { $in: studentIds } });
  await ExtraHoursRequest.deleteMany({ student: { $in: studentIds } });
  const records = await AcademicRecord.deleteMany({ student: { $in: studentIds } });
  const assignments = await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removedStudents = await Student.deleteMany({ _id: { $in: studentIds } });
  const users = await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });

  // The demo terms go too, unless an offering already uses one.
  for (const { academicYear, season } of DEMO_TERMS) {
    const demoTerm = await Term.findOne({ academicYear, season }).lean();
    if (demoTerm && !(await Offering.exists({ term: demoTerm._id }))) {
      await Term.deleteOne({ _id: demoTerm._id });
      console.log(`  removed the demo academic term ${season} ${academicYear}`);
    }
  }
  // The stand-in Term documents made for the extra hours of plan terms (see planExtraHours.js).
  const standIns = await removePlanTermDocs();
  if (standIns) console.log(`  removed ${standIns} stand-in Term documents for plan terms`);

  let coursesRemoved = 0;
  // REQ-060: a course the main catalogue (seed 03) also has, CSEN 6801 Bachelor Project, is not this seed's to remove
  const catalogueCodes = new Set(catalogueCourses.map((course) => course.code.toLowerCase()));
  for (const { code } of SCENARIO_COURSES) {
    if (catalogueCodes.has(code.toLowerCase())) {
      console.log(`  kept ${code}: it belongs to the main catalogue (seed 03)`);
      continue;
    }
    if (await AcademicRecord.exists({ courseCode: code })) {
      console.log(`  kept ${code}: another student has a record for it`);
      continue;
    }
    const result = await Course.deleteOne({ code }).collation(CODE_COLLATION);
    coursesRemoved += result.deletedCount;
  }

  console.log(
    `  graduation plan demo removed: ${removedStudents.deletedCount} students, ${users.deletedCount} accounts, ` +
      `${records.deletedCount} records, ${assignments.deletedCount} assignments, ${plans.deletedCount} plans, ` +
      `${exams.deletedCount} exit exam requests, ${coursesRemoved} courses`,
  );
}

// Run on its own: `node seeds/14-graduation-plan-demo.seed.js [--cleanup]`. When seeds/index.js imports this file,
// nothing runs here and its default export only prints how to run the demo.
const isMain =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isMain) {
  if (env.nodeEnv === 'production') {
    console.error('Refusing to seed in production.');
    process.exit(1);
  }
  await connectDB();
  try {
    if (process.argv.includes('--cleanup')) await cleanup();
    else await seedDemo();
  } finally {
    await disconnectDB();
  }
}
