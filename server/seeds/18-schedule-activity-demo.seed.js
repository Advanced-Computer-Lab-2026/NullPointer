// REQ-123/124 demo data: processing and reopening history for up to 3 existing advising schedules, so the schedule
// activity page shows processed and reopened rows with versions, staff snapshots and a reopening reason.
// Owner: Omar Elhousseiny. Numbered 18 so it runs after 15-advising-deadline-reminders, which creates the schedules.
// Uses existing data only (the schedules, the advisor and coordinator users from 01-users). Safe to run twice: a
// schedule that already has activity is skipped.
// The history always matches the schedule's current status (version numbers follow recordScheduleActivity):
//   processed schedule   -> processed v1, reopened v2, processed v2 (it was reopened once and processed again)
//   any other schedule   -> processed v1, reopened v2 (reopening returned it to draft, REQ-082)
// Rows are inserted with explicit createdAt values spread over the last few weeks.
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import ScheduleActivity from '../src/models/ScheduleActivity.js';
import { ADVISING_SCHEDULE_STATUS, ROLES, SCHEDULE_ACTIVITY_ACTIONS } from '../src/config/constants.js';

const NAME = '18-schedule-activity-demo';
const { PROCESSED, REOPENED } = SCHEDULE_ACTIVITY_ACTIONS;
const DAY = 24 * 60 * 60 * 1000;
const REASONS = [
  "Student's approved extra hours changed the course load",
  'A mandatory course was removed after the schedule was processed',
  'The student was approved for a makeup exam that clashes with a tutorial',
];

const snapshot = (user) => ({ performedBy: user._id, staffName: user.fullName, staffEmail: user.email, staffRole: user.role });

export default async function seed() {
  const [advisorUser, coordinator] = await Promise.all([
    User.findOne({ role: ROLES.ADVISOR }).sort({ createdAt: 1 }).lean(),
    User.findOne({ role: ROLES.COORDINATOR }).sort({ createdAt: 1 }).lean(),
  ]);
  if (!advisorUser || !coordinator) {
    console.log(`  ${NAME}: no advisor or coordinator user, skipped`);
    return;
  }

  // Prefer processed schedules (they show the full history), then any others
  const processed = await AdvisingSchedule.find({ status: ADVISING_SCHEDULE_STATUS.PROCESSED }).sort({ _id: 1 }).limit(3).lean();
  const others =
    processed.length < 3
      ? await AdvisingSchedule.find({ status: { $ne: ADVISING_SCHEDULE_STATUS.PROCESSED } })
          .sort({ _id: 1 })
          .limit(3 - processed.length)
          .lean()
      : [];
  const schedules = [...processed, ...others];
  if (schedules.length === 0) {
    console.log(`  ${NAME}: no advising schedules found, skipped`);
    return;
  }

  const students = await Student.find({ _id: { $in: schedules.map((s) => s.student) } })
    .select('studentId advisor')
    .populate('advisor', 'fullName email role')
    .lean();
  const studentById = new Map(students.map((s) => [String(s._id), s]));

  let created = 0;
  for (const [index, schedule] of schedules.entries()) {
    const student = studentById.get(String(schedule.student));
    if (!student) continue;
    if (await ScheduleActivity.exists({ schedule: schedule._id })) continue;

    const advisor = student.advisor && student.advisor._id ? student.advisor : advisorUser;
    const start = Date.now() - (21 - index * 4) * DAY; // first row 21, 17 or 13 days ago
    const base = { student: student._id, studentId: student.studentId, term: schedule.term, schedule: schedule._id };
    const at = (days) => {
      const date = new Date(start + days * DAY);
      return { createdAt: date, updatedAt: date };
    };
    const rows = [
      { ...base, action: PROCESSED, version: 1, ...snapshot(advisor), ...at(0) },
      { ...base, action: REOPENED, version: 2, ...snapshot(coordinator), reason: REASONS[index % REASONS.length], ...at(3) },
    ];
    if (schedule.status === ADVISING_SCHEDULE_STATUS.PROCESSED) {
      rows.push({ ...base, action: PROCESSED, version: 2, ...snapshot(advisor), ...at(5) });
    }
    await ScheduleActivity.insertMany(rows, { timestamps: false }); // keep the explicit createdAt / updatedAt
    created += rows.length;
  }
  console.log(`  ${NAME}: ${created} activity rows created`);
}
