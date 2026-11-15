// REQ-123/124 demo data: processing and reopening history for up to 3 existing advising schedules, so the schedule
// activity page shows processed and reopened rows with versions, staff snapshots and a reopening reason.
// Owner: Omar Elhousseiny (seed number 12). Uses the advising schedules that exist; when there are none (a fresh
// database seeded with `npm run seed` only), it creates up to 2 demo DRAFT schedules for advising students in the open
// advising term, shaped exactly like createDraft() in advisingSchedule.service.js. Safe to run twice: a schedule that
// already has activity is skipped, and a student who already has a schedule for that term gets no demo draft.
// Rows are inserted with explicit createdAt values (spread over the last few weeks); the version numbers follow the rule
// in recordScheduleActivity. The history matches the schedule's current status: a processed schedule gets processed v1,
// reopened v2, processed v2; any other schedule (back in draft or review) ends on its reopening: processed v1, reopened v2.
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import ScheduleActivity from '../src/models/ScheduleActivity.js';
import { ADVISING_SCHEDULE_STATUS, ROLES, SCHEDULE_ACTIVITY_ACTIONS } from '../src/config/constants.js';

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
    console.log('  12-schedule-activity-demo: no advisor or coordinator user, skipped');
    return;
  }

  // Prefer processed schedules, then any others
  const processed = await AdvisingSchedule.find({ status: ADVISING_SCHEDULE_STATUS.PROCESSED }).sort({ _id: 1 }).limit(3).lean();
  const others =
    processed.length < 3
      ? await AdvisingSchedule.find({ status: { $ne: ADVISING_SCHEDULE_STATUS.PROCESSED } })
          .sort({ _id: 1 })
          .limit(3 - processed.length)
          .lean()
      : [];
  let schedules = [...processed, ...others];
  if (schedules.length === 0) schedules = await createDemoDrafts(advisorUser);
  if (schedules.length === 0) {
    console.log('  12-schedule-activity-demo: no advising schedules and no advising students or open term, skipped');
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
    // Only a schedule that is processed now was processed again after its reopening.
    if (schedule.status === ADVISING_SCHEDULE_STATUS.PROCESSED) {
      rows.push({ ...base, action: PROCESSED, version: 2, ...snapshot(advisor), ...at(5) });
    }
    await ScheduleActivity.insertMany(rows, { timestamps: false }); // keep the explicit createdAt / updatedAt
    created += rows.length;
  }
  console.log(`  12-schedule-activity-demo: ${created} activity rows created`);
}

// Fresh database: up to 2 empty DRAFT schedules (as createDraft() makes them) for advising students in the open
// advising term, so the history has schedules to point to. Students who already have a schedule for that term are skipped.
async function createDemoDrafts(advisorUser) {
  const term = await findOpenAdvisingTerm();
  if (!term) return [];
  const advisingUsers = await User.find({ role: ROLES.ADVISING_STUDENT }).select('_id').lean();
  const students = await Student.find({ user: { $in: advisingUsers.map((u) => u._id) } })
    .sort({ studentId: 1 })
    .select('_id')
    .lean();
  const drafts = [];
  for (const student of students) {
    if (drafts.length === 2) break;
    if (await AdvisingSchedule.exists({ student: student._id, term: term._id })) continue;
    const draft = await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      entries: [],
      createdBy: advisorUser._id,
      updatedBy: advisorUser._id,
    });
    await recomputeWorkflowState(student._id); // the student is now at Draft, derived like after createDraft()
    drafts.push(draft.toObject());
  }
  if (drafts.length) console.log(`  12-schedule-activity-demo: ${drafts.length} demo draft schedules created`);
  return drafts;
}
