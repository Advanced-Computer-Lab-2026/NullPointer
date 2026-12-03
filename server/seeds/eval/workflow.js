// The advising scenarios of the evaluation seed (Sprint 2). Every state is reached by calling the same services the
// app's endpoints call, in the order a real term would: drafts, mandatory-course removals, processing, extra hours and
// their settlement, student review and slot changes, then exit exams and graduation plans.
// Two things cannot go through a service and are stored directly, with exactly the fields the service writes:
// the two card results (the seed cannot type a card at the gateway) and the `current` academic records.
import {
  ADVISING_SCHEDULE_STATUS,
  EXIT_EXAM_STATUS,
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  GRADUATION_PLAN_STATUS,
  MANDATORY_REMOVAL_STATUS,
  PAYMENT_METHODS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
} from '../../src/config/constants.js';
import AcademicRecord from '../../src/models/AcademicRecord.js';
import AdvisingSchedule from '../../src/models/AdvisingSchedule.js';
import ExtraHoursRequest from '../../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../../src/models/FinancialRecord.js';
import Offering from '../../src/models/Offering.js';
import SlotChangeRequest from '../../src/models/SlotChangeRequest.js';
import {
  createDraft,
  markReadyForReview,
  processSchedule,
  reopenSchedule,
  saveDraft,
} from '../../src/services/advisingSchedule.service.js';
import { saveMandatoryCourses } from '../../src/services/advisingCourses.service.js';
import { addCourseToDraft } from '../../src/services/draftCourses.service.js';
import { createRemovalRequest } from '../../src/services/mandatoryRemoval.service.js';
import { decideRemovalRequest } from '../../src/services/mandatoryRemovalReview.service.js';
import {
  decideRequest,
  requestExtraHours,
  withdrawRequest,
} from '../../src/services/extraHours.service.js';
import { chooseOption, confirmDeferral } from '../../src/services/settlement.service.js';
import { payWithWallet } from '../../src/services/payment.service.js';
import {
  approveCancellation,
  rejectCancellation,
  requestCancellation,
  withdrawCancellation,
} from '../../src/services/settlementReversal.service.js';
import {
  createSlotChangeRequest,
  withdrawSlotChangeRequest,
} from '../../src/services/slotChangeRequest.service.js';
import { decideSlotChangeRequest } from '../../src/services/slotChangeReview.service.js';
import { createExitExamRequest } from '../../src/services/exitExamRequest.service.js';
import { decideExitExamReview } from '../../src/services/exitExamReview.service.js';
import { createGraduationPlan } from '../../src/services/graduationPlanSave.service.js';
import { submitGraduationPlan } from '../../src/services/graduationPlanSubmit.service.js';
import { decideGraduationPlan } from '../../src/services/graduationPlanDecision.service.js';
import { notifyEvent } from '../../src/services/notification.service.js';
import { recomputeWorkflowState } from '../../src/services/workflowState.service.js';
import { currentRowsFor } from './records.js';
import { draftCourses, draftSlots, findReplaceable, pickCourses, toEntries } from './plan.js';
import {
  advisorOf,
  advisorViewer,
  coordinatorViewer,
  courseIdOf,
  ctx,
  offeringIdOf,
  studentDocOf,
  studentViewer,
  termId,
} from './context.js';
import {
  advisingStudents,
  exitExamPlan,
  extraHoursPlan,
  graduationPlans,
  removalPlan,
  studentByKey,
} from './data.js';

const idOfStudent = (key) => studentByKey(key).studentId;

// Saves these sessions as the student's draft (REQ-074 to 078: the save takes and gives back the seats).
async function saveSlots(key, slots, viewer = advisorOf(key)) {
  await saveDraft(viewer, idOfStudent(key), {
    termId: termId(),
    entries: toEntries(slots, offeringIdOf),
  });
  ctx.schedules.set(key, slots);
}
const addCourses = async (key, codes, viewer = advisorOf(key)) => {
  for (const courseCode of codes) {
    await addCourseToDraft(viewer, idOfStudent(key), { termId: termId(), courseCode });
  }
};
// Adds courses to a saved draft and picks their slots around the ones it already has.
async function extendDraft(key, codes, viewer = advisorOf(key)) {
  const student = studentByKey(key);
  await addCourses(key, codes, viewer);
  const before = ctx.schedules.get(key);
  await saveSlots(
    key,
    [...before, ...pickCourses(ctx.timetable, codes, student.group, before)],
    viewer,
  );
}
const markReady = (key, viewer = advisorOf(key)) =>
  markReadyForReview(viewer, idOfStudent(key), { termId: termId() });
const process = (key, viewer = advisorOf(key)) =>
  processSchedule(viewer, idOfStudent(key), { termId: termId() });
const reopen = (key, reason, viewer = advisorOf(key)) =>
  reopenSchedule(viewer, idOfStudent(key), { termId: termId(), reason });

// 1. An open draft for every student who has one (REQ-062), with the mandatory courses chosen first (REQ-063), the
// other courses added from the eligible list (REQ-070/071) and their slots assigned (REQ-075/076).
async function drafts() {
  const withDraft = advisingStudents.filter((s) => s.group);
  for (const s of withDraft) {
    const viewer = advisorOf(s.key);
    const { mandatory, own, extra } = draftCourses(s);
    await createDraft(viewer, s.studentId, { termId: termId() });
    if (mandatory.length) {
      await saveMandatoryCourses(viewer, s.studentId, { termId: termId(), courseCodes: mandatory });
    }
    await addCourses(s.key, [...own, ...extra]);
    await saveSlots(s.key, draftSlots(ctx.timetable, s));
  }
  return `${withDraft.length} drafts`;
}

// 2. Mandatory-course removal requests (REQ-064 to 069): requested by the advisor on the draft, decided by the Coordinator.
async function removals() {
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const r of removalPlan) {
    const created = await createRemovalRequest(advisorOf(r.student), {
      studentId: idOfStudent(r.student),
      termId: termId(),
      courseCode: r.course,
      reason: r.reason,
      note: r.note,
    });
    if (r.decision) {
      await decideRemovalRequest(coordinatorViewer(), created.id, {
        decision: r.decision,
        note: r.decisionNote,
      });
    }
    counts[r.decision ?? MANDATORY_REMOVAL_STATUS.PENDING] += 1;
  }
  return `${removalPlan.length} removal requests (${counts.pending} pending, ${counts.approved} approved, ${counts.rejected} rejected)`;
}

// 3. The processed schedules (REQ-080 to 082), each step written to the schedule activity history (REQ-123).
//   Layla   marked ready and processed by her advisor, reopened with a reason to add one elective, then marked ready
//           and processed again: three history rows, version 2.
//   Kareem  marked ready and processed by the Coordinator.
async function processedSchedules() {
  await markReady('layla');
  await process('layla');
  await reopen(
    'layla',
    'The student asked to add the elective CSEN 914 before the advising deadline.',
  );
  await extendDraft('layla', ['CSEN 914']);
  await markReady('layla');
  await process('layla');

  await markReady('kareem', coordinatorViewer());
  await process('kareem', coordinatorViewer());
  // more schedule history for REQ-123 to 126: his advisor reopens it and processes it again
  await reopen('kareem', 'The student asked to check his lab group against his part-time job.');
  await markReady('kareem');
  await process('kareem');
  return '2 processed schedules (both reopened and processed again)';
}

// The card results the gateway would have reported, stored with the fields payment.service.js writes.
async function recordCardPayment(key, requestId) {
  const student = studentDocOf(key);
  const user = studentViewer(key);
  const request = await ExtraHoursRequest.findById(requestId).lean();
  const at = new Date();
  const record = await FinancialRecord.create({
    student: student._id,
    request: request._id,
    option: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.GATEWAY,
    amount: request.totalCost,
    status: FINANCIAL_RECORD_STATUS.PAID,
    transactionRef: `pi_3EvalSeed${key}Paid0001`,
    paidAt: at,
  });
  const saved = await ExtraHoursRequest.updateOne(
    {
      _id: request._id,
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      'settlement.option': SETTLEMENT_OPTIONS.PAY_NOW,
    },
    {
      $set: {
        'settlement.status': SETTLEMENT_STATUS.PAID,
        'settlement.method': PAYMENT_METHODS.GATEWAY,
        'settlement.financialRecord': record._id,
      },
      $push: { history: { status: SETTLEMENT_STATUS.PAID, by: user._id, at } },
    },
  );
  if (saved.modifiedCount !== 1) throw new Error(`Could not mark the request of ${key} as paid`);
  await recomputeWorkflowState(student._id);
  await notifyEvent('payment.paid', {
    users: [user._id],
    requestId: record._id,
    amount: record.amount,
  });
}
async function recordDeclinedCard(key, requestId) {
  const student = studentDocOf(key);
  const user = studentViewer(key);
  const request = await ExtraHoursRequest.findById(requestId).lean();
  const reason = 'Your card was declined.';
  await FinancialRecord.create({
    student: student._id,
    request: request._id,
    option: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.GATEWAY,
    amount: request.totalCost,
    status: FINANCIAL_RECORD_STATUS.FAILED,
    transactionRef: `pi_3EvalSeed${key}Declined0001`,
    failureReason: reason,
  });
  await ExtraHoursRequest.updateOne(
    { _id: request._id, 'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
    {
      $push: {
        history: {
          status: SETTLEMENT_STATUS.FAILED,
          by: user._id,
          at: new Date(),
          note: `Card payment failed: ${reason} Nothing was charged; the request still awaits payment.`,
        },
      },
    },
  );
}

// REQ-102 (option two): the student asks to cancel with a reason, then the Coordinator approves.
async function cancelAtStudentRequest(userId, coordinator, requestId, reason) {
  const { cancellation } = await requestCancellation(userId, requestId, { reason });
  await approveCancellation(coordinator, cancellation.id);
}

// 4. Extra-hours requests in every state (REQ-083 to 102). See `extraHoursPlan` in data.js.
async function extraHours() {
  const coordinator = coordinatorViewer();
  const { APPROVED, REJECTED } = EXTRA_HOURS_DECISION;
  for (const plan of extraHoursPlan) {
    const key = plan.student;
    const advisor = advisorOf(key);
    const userId = studentViewer(key)._id;
    const { id } = await requestExtraHours(advisor, idOfStudent(key), {
      termId: termId(),
      courseIds: plan.courses.map((code) => String(courseIdOf(code))),
    });
    const approve = () => decideRequest(coordinator, id, { decision: APPROVED, note: plan.note });
    const choose = (option) => chooseOption(userId, id, { option });

    switch (plan.outcome) {
      case 'pending':
        break;
      case 'rejected':
        await decideRequest(coordinator, id, { decision: REJECTED, note: plan.note });
        break;
      case 'withdrawn':
        await withdrawRequest(advisor, id);
        break;
      case 'awaiting': // approved, "Pay now" chosen, one declined card attempt: the student can retry or pay from the wallet
        await approve();
        await choose(SETTLEMENT_OPTIONS.PAY_NOW);
        await recordDeclinedCard(key, id);
        break;
      case 'paid_card':
        await approve();
        await choose(SETTLEMENT_OPTIONS.PAY_NOW);
        await recordCardPayment(key, id);
        break;
      case 'deferred':
        await approve();
        await choose(SETTLEMENT_OPTIONS.NEXT_INSTALLMENT);
        await confirmDeferral(userId, id);
        break;
      case 'refunded': // paid from the wallet, then refunded to it at the student's request
        await approve();
        await choose(SETTLEMENT_OPTIONS.PAY_NOW);
        await payWithWallet(userId, id);
        await cancelAtStudentRequest(userId, coordinator, id, plan.reason);
        break;
      case 'cancelled': // deferred, then the deferred charge was cancelled at the student's request
        await approve();
        await choose(SETTLEMENT_OPTIONS.NEXT_INSTALLMENT);
        await confirmDeferral(userId, id);
        await cancelAtStudentRequest(userId, coordinator, id, plan.reason);
        break;
      default:
        throw new Error(`Unknown extra-hours outcome "${plan.outcome}"`);
    }
    ctx.requests[`extraHours:${key}:${plan.outcome}`] = id;
  }

  // The paid and deferred hours are active now, so their courses can be added to the drafts (REQ-071, 091, 092).
  for (const s of advisingStudents.filter((x) => x.paidCourses)) {
    await extendDraft(s.key, s.paidCourses);
  }

  // REQ-102: earlier cancellation requests that were withdrawn or rejected, then one left pending, so the
  // Coordinator and Administrator have some to approve and reject and the student one to withdraw.
  for (const plan of extraHoursPlan.filter((p) => p.pendingCancellation)) {
    const requestId = ctx.requests[`extraHours:${plan.student}:${plan.outcome}`];
    const userId = studentViewer(plan.student)._id;
    for (const earlier of plan.cancellationHistory ?? []) {
      const { cancellation } = await requestCancellation(userId, requestId, {
        reason: earlier.reason,
      });
      if (earlier.decision === 'withdrawn') await withdrawCancellation(userId, requestId);
      else await rejectCancellation(coordinator, cancellation.id, { note: earlier.note });
    }
    await requestCancellation(userId, requestId, { reason: plan.pendingCancellation });
  }
  return `${extraHoursPlan.length} extra-hours requests (${extraHoursPlan.map((p) => p.outcome).join(', ')})`;
}

// One slot-change request of a student whose schedule is Ready for Student Review (REQ-040).
async function requestSlotChange(key, slot, note) {
  const request = await createSlotChangeRequest(studentViewer(key), {
    offeringId: String(offeringIdOf(slot.code)),
    slotId: String(slot.slotId),
    preferenceNote: note,
  });
  return String(request._id);
}
// An approved request: the advisor picks the exact replacement slot, which moves the seat (REQ-048).
async function approveSlotChange(key, used, note, response) {
  const slots = ctx.schedules.get(key);
  const found = findReplaceable(ctx.timetable, slots, used);
  if (!found) throw new Error(`No slot of ${key}'s schedule has a free replacement`);
  const id = await requestSlotChange(key, found.current, note);
  await decideSlotChangeRequest(advisorOf(key), id, {
    decision: SLOT_CHANGE_STATUS.APPROVED,
    replacementSlotId: String(found.replacement.slotId),
    responseNote: response,
  });
  ctx.schedules.set(
    key,
    slots.map((s) => (s === found.current ? found.replacement : s)),
  );
  used.add(String(found.current.slotId)).add(String(found.replacement.slotId));
}
// The next session of the wanted type that no other request of this student used.
function nextSlot(key, used, type) {
  const slots = ctx.schedules.get(key);
  const free = (s) => !used.has(String(s.slotId));
  const slot = slots.find((s) => s.type === type && free(s)) ?? slots.find(free);
  if (!slot) throw new Error(`${key} has no slot left for another slot-change request`);
  used.add(String(slot.slotId));
  return slot;
}

// 5. Student review (REQ-080) and slot-change requests in every status (REQ-040 to 048).
//   Ahmed   Ready for Student Review: approved, rejected, withdrawn and one still pending (his advisor is Hana Adel).
//   Mariam  approved and rejected by Omar Fathy, then processed and reopened with a reason (REQ-082).
async function reviewAndSlotChanges() {
  const { REJECTED } = SLOT_CHANGE_STATUS;

  await markReady('ahmed');
  const ahmed = new Set();
  await approveSlotChange(
    'ahmed',
    ahmed,
    'Group 1 fits my commute better.',
    'Approved. See the replacement slot.',
  );
  const rejected = await requestSlotChange(
    'ahmed',
    nextSlot('ahmed', ahmed, 'lecture'),
    'Any morning group.',
  );
  await decideSlotChangeRequest(advisorOf('ahmed'), rejected, {
    decision: REJECTED,
    responseNote: 'No free seats in the morning groups.',
  });
  const withdrawn = await requestSlotChange(
    'ahmed',
    nextSlot('ahmed', ahmed, 'tutorial'),
    'A Monday group, please.',
  );
  await withdrawSlotChangeRequest(studentViewer('ahmed'), withdrawn);
  // three left pending: his advisor approves one and rejects one, and he withdraws one (REQ-042, 048)
  await requestSlotChange(
    'ahmed',
    nextSlot('ahmed', ahmed, 'lab'),
    'Group 1 or a Tuesday, please.',
  );
  await requestSlotChange(
    'ahmed',
    nextSlot('ahmed', ahmed, 'lecture'),
    'An earlier lecture, please.',
  );
  await requestSlotChange('ahmed', nextSlot('ahmed', ahmed, 'tutorial'), 'Any tutorial on Sunday.');

  await markReady('mariam');
  const mariam = new Set();
  await approveSlotChange(
    'mariam',
    mariam,
    'I would like the other group for this session.',
    'Approved.',
  );
  const declined = await requestSlotChange(
    'mariam',
    nextSlot('mariam', mariam, 'tutorial'),
    'An earlier tutorial.',
  );
  await decideSlotChangeRequest(advisorOf('mariam'), declined, {
    decision: REJECTED,
    responseNote: 'The earlier tutorial clashes with your lab.',
  });
  await process('mariam');
  // more schedule history for REQ-123 to 126: reopened once already and processed again before this term's change
  await reopen('mariam', 'The student asked to move her humanities course to a morning group.');
  await markReady('mariam');
  await process('mariam');
  await reopen(
    'mariam',
    'A lab of CSEN 501 moved to another room and day; the schedule must be rebuilt.',
  );

  return '8 slot-change requests (Ahmed 6, Mariam 2); Mariam processed and reopened twice';
}

// 6. The courses of a final schedule are the courses the student is taking now (REQ-054).
async function currentCourses() {
  const processed = await AdvisingSchedule.find({
    status: ADVISING_SCHEDULE_STATUS.PROCESSED,
  }).lean();
  let rows = 0;
  for (const schedule of processed) {
    const codes = [...new Set(schedule.entries.map((e) => e.courseCode))];
    await AcademicRecord.insertMany(
      currentRowsFor(codes).map((row) => ({
        ...row,
        student: schedule.student,
        course: courseIdOf(row.courseCode),
      })),
    );
    rows += codes.length;
  }
  return `${rows} current courses for ${processed.length} processed schedules`;
}

// 7. Exit-exam requests (REQ-108, 109, 115): pending, approved and rejected.
async function exitExams() {
  for (const plan of exitExamPlan) {
    const request = await createExitExamRequest(advisorViewer(plan.advisor), {
      studentId: idOfStudent(plan.student),
      courseCode: plan.course,
      reason: plan.reason,
    });
    if (plan.decision) {
      await decideExitExamReview(coordinatorViewer(), request._id, {
        decision: plan.decision,
        responseNote: plan.note,
      });
    }
  }
  const decided = exitExamPlan.filter((p) => p.decision).map((p) => p.decision);
  return `${exitExamPlan.length} exit-exam requests (${[...decided, EXIT_EXAM_STATUS.PENDING].join(', ')})`;
}

// 8. Graduation plans (REQ-103 to 114): accepted, submitted, rejected back to a draft, and a private draft.
async function plans() {
  for (const plan of graduationPlans) {
    const advisor = advisorViewer(plan.advisor);
    const studentId = idOfStudent(plan.student);
    const body = { terms: plan.terms, coveredByExitExam: Boolean(plan.coveredByExitExam) };
    if (plan.state === 'draft') {
      await createGraduationPlan(advisor, studentId, body);
      continue;
    }
    const submitted = await submitGraduationPlan(advisor, studentId, body);
    if (plan.state === 'accepted' || plan.state === 'rejected') {
      await decideGraduationPlan(coordinatorViewer(), submitted._id, {
        decision: plan.state === 'accepted' ? GRADUATION_PLAN_STATUS.ACCEPTED : 'rejected',
        responseNote: plan.note,
      });
    }
  }
  return `${graduationPlans.length} graduation plans (${graduationPlans.map((p) => p.state).join(', ')})`;
}

// 9. A full slot (REQ-047, 075): an empty CS 7 group 3 session that is an alternative of one of Ahmed's pending
// slot-change requests is marked full, so his advisor sees a full group next to a free one, and the draft editor shows
// it with no seat left. Group 3 has no published schedule and nobody holds a seat in that session, so no live action
// needs a seat there or frees one (the seats count as taken by students outside the evaluation database).
async function fullSlot() {
  const requests = await SlotChangeRequest.find({
    student: studentDocOf('ahmed')._id,
    status: SLOT_CHANGE_STATUS.PENDING,
  }).lean();
  for (const request of requests) {
    const offering = await Offering.findById(request.offering).lean();
    const slot = offering.slots.find(
      (s) => s.type === request.slotType && s.groupNumber > 2 && s.assignedCount === 0,
    );
    if (!slot) continue;
    await Offering.updateOne(
      { _id: offering._id },
      { $set: { 'slots.$[slot].assignedCount': slot.maxCapacity } },
      { arrayFilters: [{ 'slot._id': slot._id }] },
    );
    return `${request.courseCode} ${slot.type} group ${slot.groupNumber} (${slot.day} ${slot.startTime}) full, ${slot.maxCapacity} of ${slot.maxCapacity}`;
  }
  throw new Error("No empty group-3 alternative of Ahmed's pending slot changes to mark full");
}

export const workflowSteps = [
  ['advising drafts', drafts],
  ['mandatory-course removal requests', removals],
  ['processed schedules', processedSchedules],
  ['extra-hours requests and settlements', extraHours],
  ['student review and slot-change requests', reviewAndSlotChanges],
  ['a full slot', fullSlot],
  ['current courses', currentCourses],
  ['exit-exam requests', exitExams],
  ['graduation plans', plans],
];
