import ReminderLog from '../models/ReminderLog.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { sendEmail } from '../utils/sendEmail.js';
import {
  ACADEMIC_STANDING,
  APP_NAME,
  PROBATION_WARNING,
  REMINDER_KINDS,
  ROLES,
} from '../config/constants.js';

// REQ-118: "receive a warning email after remaining on probation for two consecutive semesters". Each advising student
// has a probation counter (`Student.probationStreak`). Recording a semester's standings counts that semester once per
// student: on probation (the `academicStanding` the profile shows) adds one, good standing resets it to 0. When the
// counter reaches PROBATION_WARNING.afterSemesters (2) the warning goes to the student's GUC email, once per streak.
// A ReminderLog row stops a second email for the same student and semester; a failed email is not recorded, so the
// next run tries again. It runs from the job (jobs/probationWarning.job.js) and from the Coordinator's trigger.

const DUPLICATE_KEY = 11000; // MongoDB's error code when a unique index refuses a write

export const NOT_A_SEMESTER = 'Only a Winter or Spring semester counts towards probation';
export const NOT_STARTED = 'This semester has not started yet, so its standings cannot be recorded';

export const termLabel = (term) => `${term.season} ${term.academicYear}`;
export const isSemester = (term) => PROBATION_WARNING.semesterSeasons.includes(term?.season);
const idOf = (value) => String(value?._id ?? value ?? '');

// Pure: the student's counter after this semester. `counted` is true when this semester was already counted, and then
// nothing changes. A reset also clears the warning, so a later streak warns again.
export function nextStanding(student, termId) {
  const probationStreak = student.probationStreak ?? 0;
  const probationWarningSentAt = student.probationWarningSentAt ?? null;
  if (idOf(student.lastStandingTerm) === idOf(termId)) {
    return { counted: true, onProbation: probationStreak > 0, probationStreak, probationWarningSentAt };
  }
  const onProbation = student.academicStanding === ACADEMIC_STANDING.PROBATION;
  return {
    counted: false,
    onProbation,
    probationStreak: onProbation ? probationStreak + 1 : 0,
    probationWarningSentAt: onProbation ? probationWarningSentAt : null,
  };
}

// Pure: the warning is due once the streak reaches the limit and has not been sent for this streak.
export const needsWarning = ({ probationStreak, probationWarningSentAt }) =>
  probationStreak >= PROBATION_WARNING.afterSemesters && !probationWarningSentAt;

// Pure: the email. The wording follows the workbook rule of REQ-118.
export function warningEmail({ fullName, term, streak }) {
  return {
    subject: 'Academic probation warning',
    text: [
      `Dear ${fullName || 'student'},`,
      '',
      `You have now been on academic probation for ${streak} consecutive semesters, the latest being ${termLabel(term)}.`,
      'If you do not leave probation in the following semester, you may be exposed to termination from the university.',
      '',
      'Please meet your advisor as soon as possible to plan how to improve your GPA.',
      '',
      APP_NAME,
    ].join('\n'),
  };
}

// Sends one student's warning for this semester. Returns 'sent', 'already_sent' (a run before sent it) or 'failed'.
async function sendWarning(student, user, term, streak, now) {
  const key = `${REMINDER_KINDS.PROBATION_WARNING}:${user._id}:${term._id}`;
  try {
    await ReminderLog.create({ kind: REMINDER_KINDS.PROBATION_WARNING, user: user._id, term: term._id, key, sentAt: now });
  } catch (error) {
    if (error?.code !== DUPLICATE_KEY) throw error;
    // The email went out in an earlier run that stopped before saving the date: save it, do not send again.
    await Student.updateOne({ _id: student._id }, { $set: { probationWarningSentAt: now } });
    return 'already_sent';
  }
  try {
    await sendEmail({ to: user.email, ...warningEmail({ fullName: user.fullName, term, streak }) });
  } catch (error) {
    console.error(`Probation warning email to ${user.email} failed:`, error?.message);
    await ReminderLog.deleteOne({ key });
    return 'failed';
  }
  await Student.updateOne({ _id: student._id }, { $set: { probationWarningSentAt: now } });
  return 'sent';
}

// The terms the students counted last, to skip a student whose counter is already at a later semester.
async function lastTermEnds(students) {
  const ids = [...new Set(students.map((s) => idOf(s.lastStandingTerm)).filter(Boolean))];
  if (!ids.length) return new Map();
  const terms = await Term.find({ _id: { $in: ids } }).select('_id termEnd').lean();
  return new Map(terms.map((t) => [idOf(t._id), new Date(t.termEnd).getTime()]));
}

// Counts one semester for every active advising student and sends the warnings that are due. Safe to run again: a
// semester is counted once per student (the update is filtered by the previous value), and an email once.
// Returns { term, recorded, onProbation, reset, alreadyRecorded, warned: [{ studentId, email }], failed: [...] }.
export async function recordSemesterStanding(term, now = new Date()) {
  if (!isSemester(term)) throw ApiError.badRequest(NOT_A_SEMESTER);
  if (new Date(term.termStart).getTime() > now.getTime()) throw ApiError.conflict(NOT_STARTED);

  const users = await User.find({ role: ROLES.ADVISING_STUDENT, isActive: true })
    .select('_id fullName email')
    .lean();
  const usersById = new Map(users.map((user) => [idOf(user._id), user]));
  const students = users.length
    ? await Student.find({ user: { $in: users.map((user) => user._id) } })
        .select('_id user studentId academicStanding probationStreak lastStandingTerm probationWarningSentAt')
        .lean()
    : [];
  const ends = await lastTermEnds(students);
  const termEnd = new Date(term.termEnd).getTime();

  const result = {
    term: { id: term._id, label: termLabel(term) },
    recorded: 0,
    onProbation: 0,
    reset: 0,
    alreadyRecorded: 0,
    warned: [],
    failed: [],
  };

  for (const student of students) {
    const user = usersById.get(idOf(student.user));
    const lastEnd = ends.get(idOf(student.lastStandingTerm));
    const next = nextStanding(student, term._id);

    if (!next.counted && lastEnd !== undefined && lastEnd > termEnd) {
      result.alreadyRecorded += 1; // a later semester is already counted: an older one cannot be added in between
      continue;
    }
    if (next.counted) {
      result.alreadyRecorded += 1;
    } else {
      const saved = await Student.updateOne(
        { _id: student._id, lastStandingTerm: student.lastStandingTerm ?? null },
        {
          $set: {
            probationStreak: next.probationStreak,
            lastStandingTerm: term._id,
            probationWarningSentAt: next.probationWarningSentAt,
          },
        },
      );
      if (saved.matchedCount !== 1) {
        result.alreadyRecorded += 1; // another run counted this student a moment ago and sends their email
        continue;
      }
      result.recorded += 1;
      if (next.onProbation) result.onProbation += 1;
      else if ((student.probationStreak ?? 0) > 0) result.reset += 1;
    }

    if (!needsWarning(next)) continue;
    const outcome = await sendWarning(student, user, term, next.probationStreak, now);
    const entry = { studentId: student.studentId, email: user.email };
    if (outcome === 'failed') result.failed.push(entry);
    else if (outcome === 'sent') result.warned.push(entry);
  }
  return result;
}

export const TERM_NOT_FOUND = 'Term not found';

// The trigger (POST /api/terms/:termId/standings): records the standings of one term, by id.
export async function recordStandingsForTerm(termId, now = new Date()) {
  const term = await Term.findById(termId).lean();
  if (!term) throw ApiError.notFound(TERM_NOT_FOUND);
  return recordSemesterStanding(term, now);
}

// The job: the latest Winter or Spring semester that has ended, or null when none has.
export const latestEndedSemester = (now = new Date()) =>
  Term.findOne({ season: { $in: PROBATION_WARNING.semesterSeasons }, termEnd: { $lte: now } })
    .sort({ termEnd: -1 })
    .lean();
