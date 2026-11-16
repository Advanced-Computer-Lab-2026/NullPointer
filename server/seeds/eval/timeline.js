// Dates the seeded advising work. The services stamp everything with "now", so every request, decision, payment and
// schedule action would carry the same day and the date filters (REQ-045, 067, 100, 111, 124) would have nothing to
// tell apart. Each advising student's records are moved back by that student's `daysAgo` (data.js): every date of a
// document moves by the same amount, so the order of events inside it never changes.
import AdvisingSchedule from '../../src/models/AdvisingSchedule.js';
import ExitExamRequest from '../../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../../src/models/FinancialRecord.js';
import GraduationPlan from '../../src/models/GraduationPlan.js';
import MandatoryRemovalRequest from '../../src/models/MandatoryRemovalRequest.js';
import Notification from '../../src/models/Notification.js';
import ScheduleActivity from '../../src/models/ScheduleActivity.js';
import SlotChangeRequest from '../../src/models/SlotChangeRequest.js';
import WalletTransaction from '../../src/models/WalletTransaction.js';
import { DAY, studentOf, userOf } from './context.js';
import { advisingStudents } from './data.js';

// Dates that are not "when it happened" and must stay where they are.
const KEEP = new Set(['dueDate']);

// A copy of `value` with every Date moved back by `deltaMs`. Pure.
export function shiftDates(value, deltaMs) {
  if (value instanceof Date) return new Date(value.getTime() - deltaMs);
  if (Array.isArray(value)) return value.map((item) => shiftDates(item, deltaMs));
  // plain objects only: ObjectIds and other BSON values are left as they are
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        KEEP.has(key) ? item : shiftDates(item, deltaMs),
      ]),
    );
  }
  return value;
}

async function shiftCollection(Model, filter, deltaMs) {
  const docs = await Model.collection.find(filter).toArray();
  for (const doc of docs) {
    await Model.collection.replaceOne({ _id: doc._id }, shiftDates(doc, deltaMs));
  }
  return docs.length;
}

// The collections that hold one student's advising work, by the field that names the student.
const BY_STUDENT = [
  AdvisingSchedule,
  SlotChangeRequest,
  MandatoryRemovalRequest,
  ExtraHoursRequest,
  FinancialRecord,
  ExitExamRequest,
  GraduationPlan,
  ScheduleActivity,
];

async function dateTheWork() {
  let moved = 0;
  for (const s of advisingStudents.filter((x) => x.daysAgo)) {
    const delta = s.daysAgo * DAY;
    const student = studentOf(s.email)._id;
    for (const Model of BY_STUDENT) moved += await shiftCollection(Model, { student }, delta);
    // the wallet movements of this term's payments and refunds (the earlier history keeps its own dates)
    moved += await shiftCollection(
      WalletTransaction,
      { student, 'related.kind': 'FinancialRecord' },
      delta,
    );
    // what the student was told about it
    moved += await shiftCollection(Notification, { user: userOf(s.email)._id }, delta);
  }
  return `${moved} records dated between 1 and ${Math.max(...advisingStudents.map((s) => s.daysAgo ?? 0))} days ago`;
}

export const datingSteps = [['dates of the advising work', dateTheWork]];
