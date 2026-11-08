// REQ-061 demo data: unattended courses, so the mandatory-candidates list shows both reasons
// (failed comes from 05-academic-records: Mariam Khaled has a failed course that is not repeated).
// The courses are catalogue electives the student is not otherwise taking, so no other history changes.
// Safe to run twice: a record that already exists is left alone.
import Course from '../src/models/Course.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';

// [studentId, courseCode, academicYear, season]
export const unattendedRows = [
  ['64-10003', 'CSEN 802', '2025/2026', 'Spring'], // Mariam Khaled
  ['64-10006', 'CSEN 801', '2025/2026', 'Winter'], // Tarek Wael
];

export default async function seed() {
  let created = 0;
  for (const [studentId, courseCode, academicYear, season] of unattendedRows) {
    const [student, course] = await Promise.all([
      Student.findOne({ studentId }),
      Course.findOne({ code: courseCode }),
    ]);
    if (!student || !course) continue;
    const result = await AcademicRecord.updateOne(
      { student: student._id, courseCode, academicYear, season, sitting: 'regular' },
      {
        $setOnInsert: {
          course: course._id,
          courseName: course.name,
          creditHours: course.creditHours,
          status: 'unattended',
        },
      },
      { upsert: true },
    );
    if (result.upsertedCount) created += 1;
  }
  console.log(`  unattended demo records: ${created} created`);
}
