// Demo data for trying REQ-028 (schedule templates) until the term, catalogue and offering seeds exist.
// Course codes, names and lecture/tutorial/lab hours are the 1st-semester rows of the workbook's
// MET and DMET Curriculum sheet. The term dates, slot days/times, rooms, capacities and instructor are
// INVENTED demo values. Safe to run twice: only missing documents are created.
import { SLOT_DAYS, SLOT_TYPE_VALUES } from '../src/config/constants.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';

export const demoTerm = {
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-09-26'),
  termEnd: new Date('2027-01-30'),
  teachingStart: new Date('2026-10-03'),
  teachingEnd: new Date('2027-01-07'),
  advisingDeadline: new Date('2026-09-20'),
  swapDeadline: new Date('2026-10-15'),
};

// The catalogue Course model (REQ-018) also requires credit hours, a type, majors, a recommended
// semester and offering seasons. The curriculum sheet has none of these, so they are INVENTED demo
// values: credit hours = contact hours, type core, majors and semesters from the offering's groups
// (the catalogue calls the CS major CSEN).
const catalogueMajor = (major) => (major === 'CS' ? 'CSEN' : major);

// Builds a catalogue-valid Course document for the demo from its code, name, hours and offering groups.
export function catalogueCourse(
  [code, name, lectureHours, tutorialHours, labHours],
  eligibleGroups,
  seasons = ['Winter'],
) {
  return {
    code,
    name,
    creditHours: lectureHours + tutorialHours + labHours,
    lectureHours,
    tutorialHours,
    labHours,
    type: 'core',
    majors: [...new Set(eligibleGroups.map((group) => catalogueMajor(group.major)))],
    recommendedSemesters: eligibleGroups.map((group) => ({
      major: catalogueMajor(group.major),
      semester: group.semester,
    })),
    offeringSeasons: seasons,
  };
}

const semesterOneGroups = [
  { major: 'CS', semester: 1 },
  { major: 'DMET', semester: 1 },
];

// [code, name, lectureHours, tutorialHours, labHours] from the curriculum sheet (1st semester).
export const demoCourses = [
  ['CSEN 102', 'Introduction to Computer Science', 2, 2, 2],
  ['MATH 103', 'Maths', 4, 4, 0],
  ['CHEMt 102', 'Chemistry', 2, 2, 0],
  ['PHYS 101', 'Physics', 3, 2, 0],
  ['EDPT 201', 'Production Technology', 1, 2, 0],
].map((row) => catalogueCourse(row, semesterOneGroups));

// CHEMp 102 is a lab-only curriculum course, kept unpublished so offering views show both states.
const unpublishedLabCourse = catalogueCourse(
  ['CHEMp 102', 'Chemistry', 0, 0, 2],
  semesterOneGroups,
);

const CAPACITY = { lecture: 120, tutorial: 25, lab: 20 };
const END = { '08:30': '10:30', '10:45': '12:45', '13:00': '15:00', '15:15': '17:15' };
const slot = (type, groupNumber, day, startTime, room) => ({
  type,
  groupNumber,
  day,
  startTime,
  endTime: END[startTime],
  room,
  maxCapacity: CAPACITY[type],
});

// Group 1 fits together without clashes. PHYS 101 and EDPT 201 both have a Thursday 08:30 lecture,
// so their every-other-week lectures can alternate (week A / week B) in that time.
export const demoSlots = {
  'CSEN 102': [
    slot('lecture', 1, 'Saturday', '08:30', 'H1'),
    slot('tutorial', 1, 'Sunday', '08:30', 'C3.201'),
    slot('lab', 1, 'Monday', '08:30', 'C6.101'),
    slot('lecture', 2, 'Sunday', '15:15', 'H2'),
    slot('tutorial', 2, 'Monday', '15:15', 'C3.202'),
    slot('lab', 2, 'Tuesday', '15:15', 'C6.102'),
  ],
  'MATH 103': [
    slot('lecture', 1, 'Saturday', '10:45', 'H1'),
    slot('lecture', 1, 'Tuesday', '08:30', 'H1'),
    slot('tutorial', 1, 'Sunday', '10:45', 'C3.203'),
    slot('tutorial', 1, 'Wednesday', '08:30', 'C3.203'),
    slot('lecture', 2, 'Saturday', '15:15', 'H2'),
    slot('tutorial', 2, 'Wednesday', '15:15', 'C3.204'),
  ],
  'CHEMt 102': [
    slot('lecture', 1, 'Monday', '10:45', 'H3'),
    slot('tutorial', 1, 'Tuesday', '10:45', 'C3.205'),
  ],
  'CHEMp 102': [slot('lab', 1, 'Wednesday', '10:45', 'C6.103')],
  'PHYS 101': [
    slot('lecture', 1, 'Saturday', '13:00', 'H3'),
    slot('lecture', 1, 'Thursday', '08:30', 'H3'),
    slot('tutorial', 1, 'Sunday', '13:00', 'C3.206'),
  ],
  'EDPT 201': [
    slot('lecture', 1, 'Thursday', '08:30', 'H4'),
    slot('tutorial', 1, 'Monday', '13:00', 'C3.207'),
  ],
};

// A second term, so semester 2 can be offered again, this time with spare slots (an offering is one
// course in one term, so the same courses cannot be offered twice in Winter).
export const springTerm = {
  academicYear: '2026/2027',
  season: 'Spring',
  termStart: new Date('2027-02-06'),
  termEnd: new Date('2027-06-12'),
  teachingStart: new Date('2027-02-13'),
  teachingEnd: new Date('2027-05-20'),
  advisingDeadline: new Date('2027-02-01'),
  swapDeadline: new Date('2027-02-25'),
};

// More cohorts for testing templates. Course codes, names and hours are rows of the curriculum sheet.
// `extra` (default 0) adds that many spare slots of every needed session type to each group, so a
// Coordinator can try to pick more than the course needs; `season` defaults to Winter.
// Which major takes a course in semester 7 is NOT stated by the sheet: the split below is a demo choice.
// Every cohort gets complete, clash-free timetables for groups 1 and 2. In semesters 2 and 7 (CS) two
// odd-hour courses share one time for their every-other-week lecture, so "Find partner" has a match;
// in semester 3 and DMET semester 7 the odd-hour course has no partner.
export const extraCohorts = [
  {
    label: 'Semester 2 (CS and DMET)',
    eligibleGroups: [
      { major: 'CS', semester: 2 },
      { major: 'DMET', semester: 2 },
    ],
    groups: [1, 2],
    courses: [
      ['MATH 203', 'Mathematics I', 4, 4, 0],
      ['PHYS 202', 'Physics II', 3, 2, 0],
      ['CSEN 202', 'Introduction to Computer Programming', 2, 2, 2],
      ['ENGD 301', 'Engineering Drawing & Design', 1, 2, 0],
      ['ELCT 201', 'Digital Logic Design', 2, 2, 0],
    ],
  },
  {
    label: 'Semester 3 (CS and DMET)',
    eligibleGroups: [
      { major: 'CS', semester: 3 },
      { major: 'DMET', semester: 3 },
    ],
    groups: [1, 2],
    courses: [
      ['MATH 301', 'Mathematics III', 4, 4, 0],
      ['PHYSt 301', 'Physics III (t)', 3, 2, 0],
      ['ELCT 301', 'Electric Circuits I', 2, 2, 2],
      ['CSEN 301', 'Data Structures and Algorithms', 2, 2, 2],
    ],
  },
  {
    label: 'Semester 7 (CS)',
    eligibleGroups: [{ major: 'CS', semester: 7 }],
    groups: [1, 2],
    courses: [
      ['CSEN 701', 'Embedded System Architecture', 3, 2, 0],
      ['CSEN 702', 'Microprocessors', 3, 2, 0],
      ['CSEN 703', 'Analysis and Design of Algorithms', 2, 2, 0],
    ],
  },
  {
    label: 'Semester 7 (DMET)',
    eligibleGroups: [{ major: 'DMET', semester: 7 }],
    groups: [1, 2],
    courses: [
      ['DMET 702', 'Visualization and Animation', 3, 2, 2],
      ['DMET 703', 'Video and Audio Technology', 2, 2, 0],
      ['DMET 704', 'Multimedia & Networking', 2, 2, 0],
      ['DMET 502', 'Computer Graphics', 2, 2, 2],
    ],
  },
  {
    label: 'Semester 4 (CS and DMET), spare slots',
    eligibleGroups: [
      { major: 'CS', semester: 4 },
      { major: 'DMET', semester: 4 },
    ],
    groups: [1, 2],
    extra: 1,
    courses: [
      ['MATH 401', 'Mathematics IV Probability and Statistics', 2, 2, 0],
      ['CSEN 403', 'Concepts of Programming Languages', 2, 2, 0],
      ['CSIS 402', 'Computer Organization and System Programming', 2, 2, 0],
      ['CSEN 401', 'Computer Programming Lab', 2, 0, 2],
      ['ELCT 401', 'Electric Circuits II', 2, 2, 2],
      ['COMM 401', 'Signal and System Theory', 2, 2, 2],
    ],
  },
  {
    label: 'Semester 5 (CS), two spare slots',
    eligibleGroups: [{ major: 'CS', semester: 5 }],
    groups: [1, 2],
    extra: 2,
    courses: [
      ['MATH 501', 'Mathematics V (Discrete Math)', 2, 2, 0],
      ['CSEN 501', 'Data Base I', 2, 2, 2],
      ['CSEN 503', 'Introduction to Communication Networks', 2, 2, 0],
      ['CSEN 605', 'Digital System Design', 2, 2, 0],
      ['CSEN 502', 'Theory of Computation', 4, 2, 0],
    ],
  },
  {
    label: 'Semester 2 (CS and DMET), spare slots, Spring term',
    season: 'Spring',
    eligibleGroups: [
      { major: 'CS', semester: 2 },
      { major: 'DMET', semester: 2 },
    ],
    groups: [1, 2],
    extra: 1,
    courses: [
      ['MATH 203', 'Mathematics I', 4, 4, 0],
      ['PHYS 202', 'Physics II', 3, 2, 0],
      ['CSEN 202', 'Introduction to Computer Programming', 2, 2, 2],
      ['ENGD 301', 'Engineering Drawing & Design', 1, 2, 0],
      ['ELCT 201', 'Digital Logic Design', 2, 2, 0],
    ],
  },
];

// 24 two-hour times (four a day, Saturday to Thursday), none overlapping.
const CELLS = SLOT_DAYS.flatMap((day) =>
  ['08:30', '10:45', '13:00', '15:15'].map((startTime) => ({ day, startTime })),
);

// Builds the slots of one group for every course of a cohort, one distinct time per session.
// Lectures are floor(hours / 2) weekly sessions plus one more when the hours are odd; tutorials and
// labs are hours / 2 sessions. The first two odd-hour lectures share a time so they can alternate.
export function buildCohortSlots(cohort, groupNumber) {
  let next = ((groupNumber - 1) * 7) % CELLS.length;
  // Takes the next unused time of this group.
  const take = () => CELLS[next++ % CELLS.length];
  const oddCount = cohort.courses.filter(([, , lecture]) => lecture % 2 === 1).length;
  const sharedCell = oddCount >= 2 ? take() : null;
  let oddSeen = 0;
  const slots = {};
  // Builds one slot of the given type at the given time.
  const makeSlot = (type, cell, room) => ({
    type,
    groupNumber,
    day: cell.day,
    startTime: cell.startTime,
    endTime: END[cell.startTime],
    room,
    maxCapacity: CAPACITY[type],
  });
  cohort.courses.forEach(([code, , lecture, tutorial, lab], index) => {
    const list = [];
    // Adds one slot of the given type at the given time.
    const add = (type, cell, room) => list.push(makeSlot(type, cell, room));
    for (let i = 0; i < Math.floor(lecture / 2); i += 1) add('lecture', take(), `H${index + 1}`);
    if (lecture % 2 === 1) {
      oddSeen += 1;
      add('lecture', sharedCell && oddSeen <= 2 ? sharedCell : take(), `H${index + 1}`);
    }
    for (let i = 0; i < Math.ceil(tutorial / 2); i += 1) add('tutorial', take(), `C3.2${index}`);
    for (let i = 0; i < Math.ceil(lab / 2); i += 1) add('lab', take(), `C6.1${index}`);
    slots[code] = list;
  });
  // Spare slots come after every course's needed slots, so a complete clash-free choice always
  // exists; a spare may share a time with another course's slot, which makes picking it a clash.
  const spareRooms = { lecture: 'H9', tutorial: 'C3.99', lab: 'C6.99' };
  cohort.courses.forEach(([code, , lecture, tutorial, lab]) => {
    const hours = { lecture, tutorial, lab };
    for (const type of SLOT_TYPE_VALUES) {
      if (hours[type] === 0) continue;
      for (let i = 0; i < (cohort.extra ?? 0); i += 1) {
        slots[code].push(makeSlot(type, take(), spareRooms[type]));
      }
    }
  });
  return slots;
}

// Creates a course unless it exists, and its offering with the requested publication state unless that exists.
async function ensureOffering(term, courseData, eligibleGroups, slots, isPublished = true) {
  const course =
    (await Course.findOne({ code: courseData.code })) ?? (await Course.create(courseData));
  if (await Offering.exists({ course: course._id, term: term._id })) return false;
  await Offering.create({
    course: course._id,
    term: term._id,
    instructors: ['Demo Instructor'],
    eligibleGroups,
    isPublished,
    slots,
  });
  return true;
}

// Finds a term by year and season, or creates it.
async function ensureTerm(data) {
  return (
    (await Term.findOne({ academicYear: data.academicYear, season: data.season })) ??
    (await Term.create(data))
  );
}

export default async function seed() {
  const term = await ensureTerm(demoTerm);
  const terms = { Winter: term, Spring: await ensureTerm(springTerm) };

  let created = 0;
  for (const courseData of demoCourses) {
    if (await ensureOffering(term, courseData, semesterOneGroups, demoSlots[courseData.code]))
      created += 1;
  }
  if (
    await ensureOffering(
      term,
      unpublishedLabCourse,
      semesterOneGroups,
      demoSlots[unpublishedLabCourse.code],
      false,
    )
  ) {
    created += 1;
  }

  for (const cohort of extraCohorts) {
    const perGroup = cohort.groups.map((group) => buildCohortSlots(cohort, group));
    for (const row of cohort.courses) {
      const code = row[0];
      const slots = perGroup.flatMap((groupSlots) => groupSlots[code]);
      const courseData = catalogueCourse(row, cohort.eligibleGroups, [cohort.season ?? 'Winter']);
      const cohortTerm = terms[cohort.season ?? 'Winter'];
      if (await ensureOffering(cohortTerm, courseData, cohort.eligibleGroups, slots)) created += 1;
    }
  }
  console.log(`  demo terms ${term.academicYear} Winter and Spring: ${created} offerings created`);
}
