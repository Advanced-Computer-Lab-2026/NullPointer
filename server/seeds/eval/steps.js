// The evaluation seed steps, in order. They expect an EMPTY database (the runner drops it first) and build
// every workflow state through the app's own services where one exists (templates, the standard-group
// assignment, preferences, advising drafts), so the data obeys exactly the rules the evaluators will test.
import mongoose from 'mongoose';
import { env } from '../../src/config/env.js';
import { ADVISING_WORKFLOW_STATUSES, ROLES } from '../../src/config/constants.js';
import User from '../../src/models/User.js';
import Student from '../../src/models/Student.js';
import Advisor from '../../src/models/Advisor.js';
import AdvisorAssignment from '../../src/models/AdvisorAssignment.js';
import Course from '../../src/models/Course.js';
import Term from '../../src/models/Term.js';
import Offering from '../../src/models/Offering.js';
import AcademicRecord from '../../src/models/AcademicRecord.js';
import Notification from '../../src/models/Notification.js';
import AdvisingSchedule from '../../src/models/AdvisingSchedule.js';
import SlotChangeRequest from '../../src/models/SlotChangeRequest.js';
import MandatoryRemovalRequest from '../../src/models/MandatoryRemovalRequest.js';
import Wallet from '../../src/models/Wallet.js';
import WalletTransaction from '../../src/models/WalletTransaction.js';
import { NOTIFICATION_EVENTS } from '../../src/config/notificationEvents.js';
import { termDateIssues } from '../../src/utils/termDates.js';
import { createTemplate } from '../../src/services/scheduleTemplate.service.js';
import { assignStudent } from '../../src/services/scheduleAssignment.service.js';
import { saveMandatoryCourses } from '../../src/services/advisingCourses.service.js';
import { createRemovalRequest } from '../../src/services/mandatoryRemoval.service.js';
import { saveMyPreferences } from '../../src/services/preference.service.js';
import {
  createDraft,
  saveDraft,
  markReadyForReview,
  processSchedule,
} from '../../src/services/advisingSchedule.service.js';
import { evalCourses, validateEvalCourses } from './curriculum.js';
import { buildTimetable } from './timetable.js';
import { recordsFor, summarize } from './records.js';
import { startingProbationCounter } from '../probationStart.js';
import {
  administrator,
  advisingStudents,
  advisors,
  coordinator,
  evalTerm,
  mandatoryRemovals,
  normalStudents,
  staffAccounts,
  templates,
} from './data.js';

const SEEDED_AT = new Date('2026-09-01T09:00:00+03:00'); // when the advisors and assignments "happened"
const HOUR = 60 * 60 * 1000;

// Shared between steps (ids created by earlier steps).
const ctx = { users: new Map(), students: new Map(), courses: new Map(), offerings: new Map() };
const userOf = (email) => ctx.users.get(email);
const studentOf = (email) => ctx.students.get(email);

// 1. Accounts and student profiles. Every account gets SEED_PASSWORD (hashed by the User model).
async function accounts() {
  for (const account of [
    ...staffAccounts,
    ...normalStudents.map((s) => ({ ...s, role: ROLES.NORMAL_STUDENT })),
    ...advisingStudents,
  ]) {
    const user = await User.create({
      email: account.email,
      fullName: account.fullName,
      role: account.role,
      password: env.seedPassword,
    });
    ctx.users.set(account.email, user);
  }
  const admin = userOf(administrator.email);

  for (const s of normalStudents) {
    const student = await Student.create({
      user: userOf(s.email)._id,
      studentId: s.studentId,
      major: s.major,
      currentSemester: s.currentSemester,
    });
    ctx.students.set(s.email, student);
  }
  for (const s of advisingStudents) {
    const student = await Student.create({
      user: userOf(s.email)._id,
      studentId: s.studentId,
      major: s.major,
      currentSemester: s.currentSemester,
      workflowStatus: ADVISING_WORKFLOW_STATUSES.NOT_STARTED,
      blockingStep: 'Advisor to create the draft',
    });
    ctx.students.set(s.email, student);
    if (!s.active) {
      // Deactivated by the Administrator (REQ-010), as the real action would record it.
      await User.updateOne(
        { _id: userOf(s.email)._id },
        { $set: { isActive: false, statusChangedAt: SEEDED_AT, statusChangedBy: admin._id } },
      );
    }
  }
  return `${staffAccounts.length} staff, ${normalStudents.length} normal student, ${advisingStudents.length} advising students`;
}

// 2. The course catalogue: every course of the curriculum sheet plus 10 electives.
async function catalogue() {
  validateEvalCourses();
  for (const data of evalCourses) {
    const course = await new Course(data).save();
    ctx.courses.set(course.code, course);
  }
  return `${evalCourses.length} courses (${evalCourses.filter((c) => c.type === 'elective').length} electives)`;
}

// 3. The evaluation term and its offerings (all odd-semester courses of both majors + Winter electives).
async function termAndOfferings() {
  const issues = termDateIssues(evalTerm);
  if (issues.length)
    throw new Error(
      `Evaluation term dates are invalid: ${issues.map((i) => i.message).join('; ')}`,
    );
  if (evalTerm.advisingDeadline <= new Date()) {
    console.warn(
      '  WARNING: the advising deadline has passed: drafts and preferences will be read-only',
    );
  }
  ctx.term = await Term.create(evalTerm);
  ctx.timetable = buildTimetable();
  for (const o of ctx.timetable.offerings) {
    const offering = await Offering.create({
      course: ctx.courses.get(o.code)._id,
      term: ctx.term._id,
      instructors: o.instructors,
      eligibleGroups: o.eligibleGroups,
      isPublished: o.isPublished,
      slots: o.slots,
    });
    ctx.offerings.set(o.code, offering);
  }
  const unpublished = ctx.timetable.offerings.filter((o) => !o.isPublished).length;
  return `${ctx.term.season} ${ctx.term.academicYear}, ${ctx.offerings.size} offerings (${unpublished} unpublished)`;
}

// 4. Advisors in the advising system and their students (one earlier assignment kept as history).
async function advising() {
  const coord = userOf(coordinator.email);
  const records = [];
  for (const a of advisors) {
    records.push(
      await Advisor.create({
        user: userOf(a.email)._id,
        status: 'active',
        addedBy: coord._id,
        addedAt: SEEDED_AT,
      }),
    );
  }
  for (const s of advisingStudents) {
    const student = studentOf(s.email);
    let assignedAt = new Date(SEEDED_AT.getTime() + HOUR);
    if (s.previousAdvisor !== undefined) {
      const reassignedAt = new Date(SEEDED_AT.getTime() + 19 * 24 * HOUR);
      await AdvisorAssignment.create({
        student: student._id,
        advisor: records[s.previousAdvisor]._id,
        assignedBy: coord._id,
        assignedAt,
        unassignedAt: reassignedAt,
      });
      assignedAt = reassignedAt;
    }
    await AdvisorAssignment.create({
      student: student._id,
      advisor: records[s.advisor]._id,
      assignedBy: coord._id,
      assignedAt,
    });
    await Student.updateOne(
      { _id: student._id },
      { $set: { advisor: userOf(advisors[s.advisor].email)._id } },
    );
  }
  return `${records.length} advisors, ${advisingStudents.length} assignments`;
}

// 5. Academic history; GPA, completed hours, standing and advising reasons are calculated from it.
async function academicHistory() {
  let total = 0;
  for (const s of advisingStudents) {
    const rows = recordsFor(s);
    await AcademicRecord.insertMany(
      rows.map((r) => ({
        ...r,
        student: studentOf(s.email)._id,
        course: ctx.courses.get(r.courseCode)._id,
      })),
    );
    // REQ-118: the probation counter follows the standing the records give (see seeds/probationStart.js).
    const summary = summarize(s, rows);
    await Student.updateOne(
      { _id: studentOf(s.email)._id },
      { $set: { ...summary, ...startingProbationCounter({ ...s, ...summary }) } },
    );
    total += rows.length;
  }
  return `${total} academic records`;
}

// The { offering, slots } picks of one cohort group (all its courses, or only `codes`).
function templateCourses(major, semester, groupNumber, codes) {
  return ctx.timetable.picksFor(major, semester, groupNumber, codes).map(({ code, slots }) => ({
    offering: ctx.offerings.get(code)._id,
    slots,
  }));
}

// 6. Standard schedule templates (REQ-028), through the real service so every rule is checked.
async function standardTemplates() {
  const coord = userOf(coordinator.email);
  for (const t of templates) {
    await createTemplate(
      {
        term: ctx.term._id,
        major: t.major,
        semester: t.semester,
        groupNumber: t.groupNumber,
        publish: t.publish,
        courses: templateCourses(t.major, t.semester, t.groupNumber, t.onlyCourses),
      },
      coord._id,
    );
  }
  return `${templates.length} templates (${templates.filter((t) => t.publish).length} published)`;
}

// 7. The normal student's standard group (REQ-030), through the real service (takes the seats too).
async function standardGroups() {
  for (const s of normalStudents) {
    await assignStudent(studentOf(s.email)._id, { term: ctx.term._id, groupNumber: s.groupNumber });
  }
  return `${normalStudents.length} normal student assigned`;
}

// 8. Preferences (REQ-057) and advising schedules in every status (REQ-062/074/080/081).
async function advisingWorkflow() {
  const termId = String(ctx.term._id);
  let prefs = 0;
  for (const s of advisingStudents.filter((x) => x.preferences)) {
    await saveMyPreferences(userOf(s.email), { termId, ...s.preferences });
    prefs += 1;
  }
  const states = {};
  for (const s of advisingStudents.filter((x) => x.workflow !== 'not_started')) {
    const viewer = { _id: userOf(advisors[s.advisor].email)._id, role: ROLES.ADVISOR };
    await createDraft(viewer, s.studentId, { termId });
    const picks = ctx.timetable.picksFor(s.major, s.currentSemester, s.draft.group, s.draft.courses);
    // REQ-071/075: slots are saved only for courses chosen for the draft. These are the courses of the term being
    // advised, which the records mark as `current`, so REQ-071's eligibility check would refuse them: the seed chooses
    // them directly, as the advisor's choice.
    await AdvisingSchedule.updateOne(
      { student: studentOf(s.email)._id, term: ctx.term._id },
      { $addToSet: { addedCourses: { $each: picks.map(({ code }) => code) } } },
      { timestamps: false },
    );
    const entries = picks
      .flatMap(({ code, slots }) =>
        slots.map(({ slotId, week }) => ({
          offeringId: String(ctx.offerings.get(code)._id),
          slotId: String(slotId),
          week,
        })),
      );
    await saveDraft(viewer, s.studentId, { termId, entries });
    if (['ready', 'processed'].includes(s.workflow))
      await markReadyForReview(viewer, s.studentId, { termId });
    if (s.workflow === 'processed') await processSchedule(viewer, s.studentId, { termId });
    states[s.workflow] = (states[s.workflow] ?? 0) + 1;
  }
  return `${prefs} preference sets; schedules: ${Object.entries(states)
    .map(([k, v]) => `${v} ${k}`)
    .join(', ')}`;
}

// 8b. Slot-change requests (REQ-040 to 042) on the Ready for Student Review schedules, every status once.
async function slotChangeRequests() {
  let count = 0;
  for (const s of advisingStudents.filter((x) => x.slotChanges)) {
    const student = studentOf(s.email);
    const schedule = await AdvisingSchedule.findOne({ student: student._id, term: ctx.term._id });
    const decider = userOf(advisors[s.advisor].email)._id;
    const used = new Set();
    for (const sc of s.slotChanges) {
      const [type, nth] = sc.pick;
      const entry = schedule.entries.filter((e) => e.slotType === type)[nth];
      if (!entry) throw new Error(`${s.fullName} has no ${type} #${nth} in the schedule`);
      const offering = await Offering.findById(entry.offering).lean();
      const current = offering.slots.find((x) => String(x._id) === String(entry.slotId));
      const taken = new Set(schedule.entries.map((e) => String(e.slotId)));
      const replacement =
        sc.status === 'approved' &&
        offering.slots.find(
          (x) => x.type === type && x.groupNumber !== current.groupNumber && !taken.has(String(x._id)),
        );
      if (sc.status === 'approved' && !replacement)
        throw new Error(`No replacement slot for ${entry.courseCode} ${type}`);
      if (used.has(String(entry.slotId))) throw new Error('Two requests on the same slot');
      used.add(String(entry.slotId));

      const at = new Date(Date.now() - sc.hoursAgo * HOUR);
      const decidedAt = ['approved', 'rejected'].includes(sc.status) ? new Date(at.getTime() + HOUR) : null;
      await SlotChangeRequest.create({
        student: student._id,
        advisingSchedule: schedule._id,
        term: ctx.term._id,
        offering: entry.offering,
        courseCode: entry.courseCode,
        slotType: type,
        currentSlotId: entry.slotId,
        preferenceNote: sc.note,
        status: sc.status,
        replacementSlotId: replacement ? replacement._id : null,
        decidedBy: decidedAt ? decider : null,
        decidedAt,
        responseNote: sc.response ?? '',
        history: [
          { status: 'pending', by: userOf(s.email)._id, at },
          ...(sc.status === 'pending'
            ? []
            : [{ status: sc.status, by: decidedAt ? decider : userOf(s.email)._id, at: decidedAt ?? at, note: sc.response ?? '' }]),
        ],
        createdAt: at,
      });
      count += 1;
    }
  }
  return `${count} slot-change requests`;
}

// 8c. Mandatory-course removal requests (REQ-064 to 069) in every state; see `mandatoryRemovals` in data.js.
async function mandatoryRemovalRequests() {
  const termId = String(ctx.term._id);
  const coord = userOf(coordinator.email);
  const daysAgo = (days) => new Date(Date.now() - days * 24 * HOUR);
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const r of mandatoryRemovals) {
    const s = advisingStudents.find((x) => x.fullName === r.student);
    const advisorUser = userOf(advisors[s.advisor].email);
    const requestedAt = daysAgo(r.daysAgo);
    if (!r.decision) {
      const viewer = { _id: advisorUser._id, role: ROLES.ADVISOR, fullName: advisorUser.fullName };
      // REQ-063 then REQ-064, through the real services: every rule of the request is checked
      await saveMandatoryCourses(viewer, s.studentId, { termId, courseCodes: [r.course] });
      const created = await createRemovalRequest(viewer, {
        studentId: s.studentId,
        termId,
        courseCode: r.course,
        reason: r.reason,
        note: r.note,
      });
      // createdAt is immutable in Mongoose, so the submission day is set on the collection itself
      await MandatoryRemovalRequest.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(created.id) },
        { $set: { createdAt: requestedAt, updatedAt: requestedAt, 'history.0.at': requestedAt } },
      );
    } else {
      const decidedAt = daysAgo(r.decision.daysAgo);
      await MandatoryRemovalRequest.create({
        student: studentOf(s.email)._id,
        term: ctx.term._id,
        courseCode: r.course,
        reason: r.reason,
        note: r.note,
        requestedBy: advisorUser._id,
        status: r.decision.status,
        decidedBy: coord._id,
        decidedAt,
        decisionNote: r.decision.note,
        history: [
          { action: 'requested', by: advisorUser._id, at: requestedAt, note: r.note },
          { action: r.decision.status, by: coord._id, at: decidedAt, note: r.decision.note },
        ],
        createdAt: requestedAt,
      });
    }
    counts[r.decision?.status ?? 'pending'] += 1;
  }
  return `${mandatoryRemovals.length} removal requests (${counts.pending} pending, ${counts.approved} approved, ${counts.rejected} rejected)`;
}

// 9. Wallets with their history (REQ-089); balances are calculated, never typed.
async function wallets() {
  let count = 0;
  for (const s of advisingStudents.filter((x) => x.wallet)) {
    const student = studentOf(s.email)._id;
    let balance = 0;
    const rows = s.wallet.map(([date, type, amount, description]) => {
      balance += type === 'credit' ? amount : -amount;
      if (balance < 0) throw new Error(`Wallet of ${s.fullName} goes below zero`);
      return {
        student,
        type,
        amount,
        balanceAfter: balance,
        description,
        createdAt: new Date(date),
      };
    });
    await WalletTransaction.insertMany(rows);
    await Wallet.create({ student, balance });
    count += 1;
  }
  return `${count} wallets`;
}

// 10. In-app notifications (REQ-005) that match each account's seeded state; the newest are unread.
async function notifications() {
  const now = Date.now();
  const docs = [];
  // [hoursAgo, isRead, type, title, message]
  const add = (email, hoursAgo, isRead, type, title, message, event) => {
    const createdAt = new Date(now - hoursAgo * HOUR);
    docs.push({
      user: userOf(email)._id,
      type,
      event,
      title,
      message,
      isRead,
      readAt: isRead ? createdAt : undefined,
      createdAt,
    });
  };
  // Schedules that exist but are not processed are the "open" ones the reminder counts.
  const openCount = (list) => list.filter((s) => ['draft', 'ready'].includes(s.workflow)).length;
  const addDeadlineReminder = (email, students) => {
    const payload = { count: openCount(students), deadline: evalTerm.advisingDeadline.toISOString() };
    const event = NOTIFICATION_EVENTS['advising.deadlineReminder'];
    add(email, 1, false, event.type, event.title(payload), event.message(payload), 'advising.deadlineReminder');
  };
  const termName = `${evalTerm.season} ${evalTerm.academicYear}`;
  const everyone = [...staffAccounts, ...normalStudents, ...advisingStudents];
  for (const a of everyone) {
    add(
      a.email,
      240,
      true,
      'general',
      'Welcome to the University Scheduling System',
      'Your account is ready. Your details are on the My Profile page.',
    );
    add(
      a.email,
      200,
      true,
      'account',
      'Password reminder',
      'Use Forgot Password on the login page to reset your password with a one-time code.',
    );
  }
  for (const s of normalStudents) {
    add(
      s.email,
      30,
      false,
      'schedule',
      'Standard schedule assigned',
      `You were assigned to ${s.major} semester ${s.currentSemester} group ${s.groupNumber} for ${termName}. Your schedule is on the My Schedule page.`,
    );
    add(
      s.email,
      6,
      false,
      'schedule',
      'Swap deadline',
      `Whole-schedule swap requests for ${termName} close on ${evalTerm.swapDeadline.toDateString()}.`,
    );
  }
  for (const s of advisingStudents) {
    const advisor = advisors[s.advisor];
    add(
      s.email,
      72,
      false,
      'advising',
      'Advisor assigned',
      `${advisor.fullName} (${advisor.email}) is your advisor.`,
    );
    if (s.workflow === 'ready')
      add(
        s.email,
        4,
        false,
        'schedule',
        'Schedule ready for review',
        `Your ${termName} schedule is ready. Review it on the My Schedule page.`,
      );
    if (s.workflow === 'processed')
      add(
        s.email,
        2,
        false,
        'schedule',
        'Schedule processed',
        `Your ${termName} schedule is final. You can download or print it.`,
      );
  }
  advisors.forEach((a, i) => {
    const mine = advisingStudents.filter((s) => s.advisor === i).map((s) => s.fullName);
    add(
      a.email,
      70,
      false,
      'advising',
      'Advising students assigned',
      `You advise ${mine.join(' and ')} this term.`,
    );
    // REQ-121: the advising-deadline reminder the job sends in the last 7 days, same text as the catalogue.
    addDeadlineReminder(a.email, advisingStudents.filter((s) => s.advisor === i));
  });
  addDeadlineReminder(coordinator.email, advisingStudents);
  add(
    coordinator.email,
    20,
    false,
    'general',
    'Draft template',
    'The CS semester 7 group 3 template is still a draft. Complete and publish it before assigning students.',
  );
  add(
    coordinator.email,
    5,
    false,
    'advising',
    'Students not started',
    'Some active advising students have no draft schedule yet.',
  );
  add(
    administrator.email,
    26,
    false,
    'account',
    'Inactive accounts',
    'Two advising student accounts are deactivated. Reactivate them from User Accounts if needed.',
  );
  add(
    administrator.email,
    3,
    false,
    'general',
    'Offerings',
    'One elective offering is still unpublished for the current term.',
  );
  await Notification.insertMany(docs);
  return `${docs.length} notifications`;
}

export const steps = [
  ['accounts', accounts],
  ['catalogue', catalogue],
  ['term and offerings', termAndOfferings],
  ['advisors and assignments', advising],
  ['academic history', academicHistory],
  ['schedule templates', standardTemplates],
  ['standard group assignment', standardGroups],
  ['preferences and advising schedules', advisingWorkflow],
  ['slot-change requests', slotChangeRequests],
  ['mandatory-course removal requests', mandatoryRemovalRequests],
  ['wallets', wallets],
  ['notifications', notifications],
];
