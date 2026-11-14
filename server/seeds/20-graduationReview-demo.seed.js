// Demo data for REQ-110: one submitted, one accepted and one draft graduation plan, to see that drafts stay hidden.
// Safe to run twice: a plan is created only when that student has none with that status.
import { GRADUATION_PLAN_STATUS } from '../src/config/constants.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';

const DEMOS = [GRADUATION_PLAN_STATUS.SUBMITTED, GRADUATION_PLAN_STATUS.ACCEPTED, GRADUATION_PLAN_STATUS.DRAFT];

export default async function seed() {
  const students = await Student.find({ advisor: { $ne: null } })
    .sort({ studentId: 1 })
    .limit(DEMOS.length)
    .lean();
  const advisors = await User.find({ _id: { $in: students.map((s) => s.advisor) } }, '_id email').lean();
  const emailOf = new Map(advisors.map((a) => [String(a._id), a.email]));

  let created = 0;
  const lines = [];
  for (const [index, student] of students.entries()) {
    const status = DEMOS[index];
    lines.push(`    ${student.studentId}  advisor ${emailOf.get(String(student.advisor))}  ${status}`);
    if (await GraduationPlan.exists({ student: student._id, status })) continue;

    const submitted = status !== GRADUATION_PLAN_STATUS.DRAFT;
    const at = new Date();
    await GraduationPlan.create({
      student: student._id,
      advisor: student.advisor,
      status,
      terms: [{ order: 1, season: 'Winter', semester: 8, courseCodes: ['CSEN 801'], creditHours: 12 }],
      submittedAt: submitted ? at : null,
      history: submitted ? [{ status: GRADUATION_PLAN_STATUS.SUBMITTED, by: student.advisor, at, note: '' }] : [],
    });
    created += 1;
  }
  console.log(`  graduation-review demo plans: ${created} created`);
  for (const line of lines) console.log(line);
}