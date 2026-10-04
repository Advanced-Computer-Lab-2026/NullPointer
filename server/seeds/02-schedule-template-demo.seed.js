// Demo data for trying REQ-028 (schedule templates) until the term, catalogue and offering seeds exist.
// Course codes, names and lecture/tutorial/lab hours are the 1st-semester rows of the workbook's
// MET and DMET Curriculum sheet. The term dates, slot days/times, rooms, capacities and instructor are
// INVENTED demo values. Safe to run twice: only missing documents are created.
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

// [code, name, lectureHours, tutorialHours, labHours] from the curriculum sheet (1st semester).
// CHEMp 102 (lab only) is left out: the current Offering model requires at least one lecture slot.
export const demoCourses = [
  ['CSEN 102', 'Introduction to Computer Science', 2, 2, 2],
  ['MATH 103', 'Maths', 4, 4, 0],
  ['CHEMt 102', 'Chemistry', 2, 2, 0],
  ['PHYS 101', 'Physics', 3, 2, 0],
  ['EDPT 201', 'Production Technology', 1, 2, 0],
].map(([code, name, lectureHours, tutorialHours, labHours]) => ({
  code,
  name,
  lectureHours,
  tutorialHours,
  labHours,
}));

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

export default async function seed() {
  const term =
    (await Term.findOne({ academicYear: demoTerm.academicYear, season: demoTerm.season })) ??
    (await Term.create(demoTerm));

  let created = 0;
  for (const courseData of demoCourses) {
    const course =
      (await Course.findOne({ code: courseData.code })) ?? (await Course.create(courseData));
    if (await Offering.exists({ course: course._id, term: term._id })) continue;
    await Offering.create({
      course: course._id,
      term: term._id,
      instructors: ['Demo Instructor'],
      eligibleGroups: [
        { major: 'CS', semester: 1 },
        { major: 'DMET', semester: 1 },
      ],
      isPublished: true,
      slots: demoSlots[courseData.code],
    });
    created += 1;
  }
  console.log(`  demo term ${term.academicYear} ${term.season}: ${created} offerings created`);
}
