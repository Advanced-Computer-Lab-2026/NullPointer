import { ACADEMIC_STANDING } from '../src/config/constants.js';

// REQ-118: the probation counter a seeded advising student starts with, so the evaluator can demonstrate the warning
// email with one press of "Record standings" on the current term (Terms page, Administrator).
//   on probation now             -> 1: the previous semester was on probation too, so the press makes it 2 and emails
//   `probationLastSemester: true` -> 1 while in good standing now: the press shows the counter going back to 0
//   anyone else                  -> 0
// `lastStandingTerm` stays null: the previous semester is implied, so no extra past Term is created.
// Pure (used by both seeds and their tests).
export function startingProbationCounter({ academicStanding, probationLastSemester = false }) {
  const streak = academicStanding === ACADEMIC_STANDING.PROBATION || probationLastSemester ? 1 : 0;
  return { probationStreak: streak, lastStandingTerm: null, probationWarningSentAt: null };
}
