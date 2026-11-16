// Demo data for REQ-115: one pending, one approved and one rejected exit-exam request for three advising students.
// Safe to run twice: a request is created only when that student has none for that course.
import { EXIT_EXAM_STATUS, ROLES } from '../src/config/constants.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';

const DEMOS = [
  { courseCode: 'CSEN 602', status: EXIT_EXAM_STATUS.PENDING, reason: 'One course left to graduate.', note: '' },
  {
    courseCode: 'CSEN 603',
    status: EXIT_EXAM_STATUS.APPROVED,
    reason: 'Failed twice, all other courses passed.',
    note: 'Approved. Register for the exit exam this term.',
  },
  {
    courseCode: 'CSEN 604',
    status: EXIT_EXAM_STATUS.REJECTED,
    reason: 'The course is offered every term.',
    note: 'Not enough grounds: please retake the course in the next term.',
  },
];

export default async function seed() {
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR, isActive: true }).sort({ email: 1 });
  if (!coordinator) throw new Error('Run the user seeds first');

  const users = await User.find({ role: ROLES.ADVISING_STUDENT, isActive: true }, '_id email')
    .sort({ email: 1 })
    .lean();
  const emailOf = new Map(users.map((u) => [String(u._id), u.email]));
  const students = await Student.find({ user: { $in: users.map((u) => u._id) }, advisor: { $ne: null } })
    .sort({ studentId: 1 })
    .limit(DEMOS.length)
    .lean();

  let created = 0;
  const lines = [];
  for (const [index, student] of students.entries()) {
    const demo = DEMOS[index];
    lines.push(`    ${emailOf.get(String(student.user))}  ${demo.courseCode}  ${demo.status}`);
    if (await ExitExamRequest.exists({ student: student._id, courseCode: demo.courseCode })) continue;

    const decided = demo.status !== EXIT_EXAM_STATUS.PENDING;
    // Requested 3 days ago and decided 1 day later, so "Requested on" and the history agree.
    const DAY = 24 * 60 * 60 * 1000;
    const requestedAt = new Date(Date.now() - 3 * DAY);
    const decidedAt = new Date(requestedAt.getTime() + DAY);
    const doc = {
      createdAt: requestedAt,
      updatedAt: decided ? decidedAt : requestedAt,
      student: student._id,
      advisor: student.advisor,
      courseCode: demo.courseCode,
      reason: demo.reason,
      status: demo.status,
      decidedBy: decided ? coordinator._id : null,
      decidedAt: decided ? decidedAt : null,
      responseNote: decided ? demo.note : '',
      history: [
        { status: EXIT_EXAM_STATUS.PENDING, by: student.advisor, at: requestedAt, note: '' },
        ...(decided ? [{ status: demo.status, by: coordinator._id, at: decidedAt, note: demo.note }] : []),
      ],
    };
    // timestamps: false keeps the dates above instead of "now".
    await ExitExamRequest.create([doc], { timestamps: false });
    created += 1;
  }
  console.log(`  exit-exam demo requests: ${created} created`);
  for (const line of lines) console.log(line);
}
