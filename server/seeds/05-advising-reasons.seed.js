// Sample advising reasons so the advising-student filter (REQ-052) can be tested.
// Safe to run twice: it sets the same values every time.
import { ADVISING_REASONS, SITTINGS, TERM_SEASONS } from '../src/config/constants.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js'; // *NEW*

const [PROBATION, FAILED, UNATTENDED, UNDECLARED, TRANSFER] = ADVISING_REASONS;

const compareRecords = (a, b) =>
  a.academicYear.localeCompare(b.academicYear) ||
  TERM_SEASONS.indexOf(a.season) - TERM_SEASONS.indexOf(b.season) ||
  SITTINGS.indexOf(a.sitting) - SITTINGS.indexOf(b.sitting);

export default async function seed() {
  const students = await Student.find();
  let updated = 0;

  for (const student of students) {
    const reasons = [];

    // 1. Probation
    if (student.academicStanding === 'Probation') {
      reasons.push(PROBATION);
    }

    // 2. Undeclared Major
    if (!student.major) {
      reasons.push(UNDECLARED);
    }

    const records = await AcademicRecord.find({ student: student._id });

    // Group records to find the LATEST sitting per course
    const sortedRecords = [...records].sort(compareRecords);
    const latestByCourse = new Map();
    for (const record of sortedRecords) {
      latestByCourse.set(record.courseCode, record);
    }
    
    // Evaluate only the most recent attempt for each course
    const latestRecords = [...latestByCourse.values()];

    // 3. Unattended courses
    const hasUnattended = latestRecords.some((r) => r.status === 'unattended');
    if (hasUnattended) {
      reasons.push(UNATTENDED);
    }

    // 4. Failed courses
    const hasFailed = latestRecords.some((r) => r.status === 'failed');
    if (hasFailed) {
      reasons.push(FAILED);
    }

    // 5. Fallback
    if (reasons.length === 0) {
      reasons.push(TRANSFER);
    }

    await Student.updateOne(
      { _id: student._id },
      { $set: { advisingReasons: reasons } }
    );
    
    updated++;
  }

  console.log(`  advising reasons dynamically calculated for ${updated} students`);
}