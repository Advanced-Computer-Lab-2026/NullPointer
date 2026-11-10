// Demo data for REQ-121: two unfinished schedules assigned to advisor1 in the current advising term.
// Safe to run twice: it creates only the schedules that do not already exist, then uses the job's log
// to avoid duplicating the advisor or coordinator notification.
import { ADVISING_SCHEDULE_STATUS, ROLES, TERM_SEASONS } from '../src/config/constants.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { runAdvisingDeadlineReminders } from '../src/jobs/reminders.job.js';
import { findOpenAdvisingTerm } from '../src/services/termLookup.js';

const DAY = 24 * 60 * 60 * 1000;

// Returns the current term, adding one future demo term only when every existing deadline has passed.
async function currentDemoTerm(now) {
  const open = await findOpenAdvisingTerm(now);
  if (open) return open;

  for (let year = now.getUTCFullYear(); year < now.getUTCFullYear() + 4; year += 1) {
    for (const season of [...TERM_SEASONS].reverse()) {
      const academicYear = `${year}/${year + 1}`;
      if (await Term.exists({ academicYear, season })) continue;
      return Term.create({
        academicYear,
        season,
        termStart: now,
        termEnd: new Date(now.getTime() + 120 * DAY),
        teachingStart: now,
        teachingEnd: new Date(now.getTime() + 100 * DAY),
        advisingDeadline: new Date(now.getTime() + 7 * DAY),
        swapDeadline: new Date(now.getTime() + 14 * DAY),
      });
    }
  }

  throw new Error('Could not add a future demo term for advising-deadline reminders');
}

export default async function seed() {
  const now = new Date();
  const [term, advisor] = await Promise.all([
    currentDemoTerm(now),
    User.findOne({ email: 'advisor1@guc.edu.eg', role: ROLES.ADVISOR }),
  ]);
  if (!advisor) throw new Error('advisor1@guc.edu.eg is required before reminder demo seeding');

  const students = await Student.find({ advisor: advisor._id }).sort({ studentId: 1 }).limit(2).lean();
  let created = 0;
  for (const student of students) {
    const exists = await AdvisingSchedule.exists({ student: student._id, term: term._id });
    if (exists) continue;
    await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      entries: [],
      createdBy: advisor._id,
      updatedBy: advisor._id,
    });
    created += 1;
  }

  const result = await runAdvisingDeadlineReminders(now);
  console.log(
    `  advising deadline reminders for ${term.academicYear} ${term.season}: ${created} schedules created; ${result.sent} sent`,
  );
}
