// Demo-data helpers for the extra hours of a graduation plan term (graduationPlan.service.js, extraHoursOfTerm).
// Not a seed itself (the name does not end in .seed.js): the graduation plan seeds 14, 17 and 18 import it.
//
// The plan adds to each term the largest hoursAboveAllowance of the student's APPROVED extra-hours requests for that
// term whose settlement is paid or deferred to the next installment. A plan term is named by an academic year and a
// season and has extra hours only when a Term document for it exists. A plan term lies AFTER the latest academic term,
// and the latest term is the one with the newest start date, so a real calendar term can never be a plan term. The demo
// therefore makes stand-in Term documents with start dates in 2019: they are never the latest term, and their deadlines
// are in the past, so no other feature sees them as open. They are marked by DEMO_MARK and removed by the cleanups.
import Term from '../src/models/Term.js';
import Offering from '../src/models/Offering.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import {
  CREDIT_HOUR_LIMITS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
} from '../src/config/constants.js';

const DAY = 24 * 60 * 60 * 1000;
const DEMO_MARK = new Date('2020-01-02T00:00:00.000Z'); // the swap deadline of every stand-in Term document
const PAST = new Date('2020-01-01T00:00:00.000Z');
const FIRST_START = new Date('2019-01-01T00:00:00.000Z').getTime();

// The Term document of a plan term ({ academicYear, season }), made when it is missing. An existing document, real or
// made before, is never changed.
export async function ensurePlanTermDoc({ academicYear, season }) {
  const existing = await Term.findOne({ academicYear, season }).lean();
  if (existing) return existing;

  const slot = await Term.countDocuments({ swapDeadline: DEMO_MARK });
  const start = FIRST_START + slot * 30 * DAY;
  return Term.create({
    academicYear,
    season,
    termStart: new Date(start),
    termEnd: new Date(start + 20 * DAY),
    teachingStart: new Date(start + 3 * DAY),
    teachingEnd: new Date(start + 18 * DAY),
    advisingDeadline: PAST,
    swapDeadline: DEMO_MARK,
  });
}

// Removes the stand-in Term documents (unless an offering uses one). Returns how many were removed.
export async function removePlanTermDocs() {
  let removed = 0;
  for (const term of await Term.find({ swapDeadline: DEMO_MARK }).lean()) {
    if (await Offering.exists({ term: term._id })) continue;
    await Term.deleteOne({ _id: term._id });
    removed += 1;
  }
  return removed;
}

// One extra-hours request of a student for one Term document and one catalogue course. `status` is the Coordinator's
// decision (approved by default) and `settlementStatus` the settlement (a SETTLEMENT_STATUS value, or null for none).
// `hoursAboveAllowance` is the number the plan adds to the term's limit.
export async function createExtraHoursRequest({
  studentId,
  allowance,
  term,
  course,
  advisorUser,
  coordinator,
  hoursAboveAllowance,
  status = EXTRA_HOURS_DECISION.APPROVED,
  settlementStatus = null,
}) {
  const hours = course.creditHours;
  const rate = EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
  const asked = new Date('2026-10-12T10:00:00+03:00');
  const decided = new Date('2026-10-14T12:00:00+03:00');
  const responseNote = 'Approved: the student graduates within a year.';
  const isDecided = status !== EXTRA_HOURS_DECISION.PENDING;

  return ExtraHoursRequest.create({
    student: studentId,
    term: term._id,
    requestedBy: advisorUser._id,
    courses: [
      { course: course._id, courseCode: course.code, hours, isRepeat: false, rate, subtotal: hours * rate },
    ],
    totalHours: hours,
    totalCost: hours * rate,
    eligibility: {
      notOnProbation: true,
      graduatingWithinYear: true,
      allowance,
      scheduledHours: 0,
      otherExtraHours: 0,
      projectedHours: hours,
      maximumHours: CREDIT_HOUR_LIMITS.maximumHours,
      hoursAboveAllowance,
      hoursAboveAllowanceLimit: null,
      passed: true,
    },
    status,
    ...(isDecided ? { decidedBy: coordinator._id, decidedAt: decided, responseNote } : {}),
    ...(settlementStatus ? { settlement: { status: settlementStatus } } : {}),
    history: [
      { status: EXTRA_HOURS_DECISION.PENDING, by: advisorUser._id, at: asked, note: 'Extra hours' },
      ...(isDecided
        ? [{ status, by: coordinator._id, at: decided, note: responseNote }]
        : []),
      ...(settlementStatus ? [{ status: settlementStatus, at: decided }] : []),
    ],
  });
}
