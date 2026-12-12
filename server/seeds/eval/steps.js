// The evaluation seed steps, in order. They expect an EMPTY database (the runner drops it first) and build every
// state through the app's own services wherever one exists, so the data obeys exactly the rules the evaluators test.
// This file builds the foundation (accounts, catalogue, terms, offerings, advisors, history, standard schedules and
// swaps); workflow.js builds the advising scenarios; timeline.js dates them.
//
// NO EMAIL is sent by any step: the three places that send email (password reset, advisor added or removed, probation
// warning) are never called, and the probation counters are stored so that starting the server sends nothing either.
import { env } from '../../src/config/env.js';
import {
  ADVISING_WORKFLOW_STATUSES,
  APP_NAME,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  MANDATORY_REMOVAL_REASONS,
  ROLES,
  SETTLEMENT_STATUS,
  SWAP_REQUEST_STATUS,
} from '../../src/config/constants.js';
import User from '../../src/models/User.js';
import Student from '../../src/models/Student.js';
import Advisor from '../../src/models/Advisor.js';
import AdvisorAssignment from '../../src/models/AdvisorAssignment.js';
import Course from '../../src/models/Course.js';
import Term from '../../src/models/Term.js';
import Offering from '../../src/models/Offering.js';
import AcademicRecord from '../../src/models/AcademicRecord.js';
import Notification from '../../src/models/Notification.js';
import Schedule from '../../src/models/Schedule.js';
import ScheduleTemplate from '../../src/models/ScheduleTemplate.js';
import SwapEntry from '../../src/models/SwapEntry.js';
import SwapMatch from '../../src/models/SwapMatch.js';
import SwapRequest from '../../src/models/SwapRequest.js';
import Wallet from '../../src/models/Wallet.js';
import WalletTransaction from '../../src/models/WalletTransaction.js';
import { termDateIssues } from '../../src/utils/termDates.js';
import { createTemplate } from '../../src/services/scheduleTemplate.service.js';
import { assignStudent } from '../../src/services/scheduleAssignment.service.js';
import { saveMyPreferences } from '../../src/services/preference.service.js';
import {
  completeSwapRequest,
  createSwapRequest,
  withdrawSwapRequest,
} from '../../src/services/swapRequest.service.js';
import { recomputeWorkflowState } from '../../src/services/workflowState.service.js';
import ExtraHoursRequest from '../../src/models/ExtraHoursRequest.js';
import { createRemovalRequest } from '../../src/services/mandatoryRemoval.service.js';
import { decideRemovalRequest } from '../../src/services/mandatoryRemovalReview.service.js';
import { checkEligibility, hoursPicture } from '../../src/services/extraHours.service.js';
import { createEntry, withdrawMyEntry } from '../../src/services/swapEntry.service.js';
import { confirmMatch, declineMatch } from '../../src/services/swapMatch.service.js';
import { runAdvisingDeadlineReminders } from '../../src/jobs/reminders.job.js';
import { evalCourses, validateEvalCourses } from './curriculum.js';
import { buildTimetable } from './timetable.js';
import { recordsFor, summarize } from './records.js';
import { ctx, DAY, HOUR, studentOf, userOf } from './context.js';
import { workflowSteps } from './workflow.js';
import { datingSteps } from './timeline.js';
import {
  administrator,
  advisingStudents as sheetAdvisingStudents,
  agentDemoStudents,
  advisors,
  coordinator,
  evalTerm,
  normalStudents,
  pastOfferingCodes,
  pastTerm,
  NOT_OFFERED_ELECTIVE,
  MARKET_HISTORY_DAYS_AGO,
  staffAccounts,
  swapMarketCast,
  templates,
} from './data.js';

const SEEDED_AT = new Date('2026-09-01T09:00:00+03:00'); // when the advisors and assignments "happened"
// The 10 advising students of the Evaluation DB sheet plus the 6 schedule-agent demo students (Sprint 3): accounts,
// advisors, academic history and preferences are built the same way for both.
const advisingStudents = [...sheetAdvisingStudents, ...agentDemoStudents];

// 1. Accounts and student profiles. Every account gets SEED_PASSWORD (hashed by the User model).
async function accounts() {
  for (const account of [...staffAccounts, ...normalStudents, ...advisingStudents]) {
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
  return `${staffAccounts.length} staff, ${normalStudents.length} normal students, ${advisingStudents.length} advising students`;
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

// 3. The evaluation term and its offerings (all odd-semester courses of both majors, the Winter electives, and the
// Seminar and Project Management for bachelor students).
async function termAndOfferings() {
  const issues = termDateIssues(evalTerm);
  if (issues.length) {
    throw new Error(
      `Evaluation term dates are invalid: ${issues.map((i) => i.message).join('; ')}`,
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

// 4. Last Winter and its offerings: the source for duplicating offerings into the current term (REQ-024).
// CSEN 701, CSEN 703 and CSEN 911 already exist in the current term, so a copy skips them. CSEN 915 does not, so it is
// copied as an unpublished draft; its lecture sits in the room, at the time and with the instructor of the current
// CSEN 701 lecture, so the copy also reports a room conflict and an instructor conflict.
async function lastWinter() {
  const issues = termDateIssues(pastTerm);
  if (issues.length)
    throw new Error(`Past term dates are invalid: ${issues.map((i) => i.message).join('; ')}`);
  ctx.pastTerm = await Term.create(pastTerm);
  const copyOf = (slot) => ({
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
  });
  const current = (code) => ctx.timetable.offerings.find((o) => o.code === code);
  const clashWith = current('CSEN 701');
  for (const code of pastOfferingCodes) {
    const source = current(code);
    const isNew = code === NOT_OFFERED_ELECTIVE;
    await Offering.create({
      course: ctx.courses.get(code)._id,
      term: ctx.pastTerm._id,
      instructors: isNew ? clashWith.instructors : source.instructors,
      eligibleGroups: isNew ? [{ major: 'CS', semester: 9 }] : source.eligibleGroups,
      isPublished: true,
      slots: isNew
        ? [
            // the same room, day and time as the current CSEN 701 group 1 lecture: a room and an instructor conflict
            copyOf({
              ...clashWith.slots.find((s) => s.type === 'lecture' && s.groupNumber === 1),
              groupNumber: 1,
            }),
            {
              type: 'tutorial',
              groupNumber: 1,
              day: 'Thursday',
              startTime: '15:45',
              endTime: '17:15',
              room: 'C7.305',
              maxCapacity: 30,
            },
          ]
        : source.slots.filter((s) => s.groupNumber === 1).map(copyOf),
    });
  }
  return `${pastTerm.season} ${pastTerm.academicYear}, ${pastOfferingCodes.length} offerings`;
}

// 5. Advisors in the advising system and their students (one earlier assignment kept as history).
// The sixth advisor account (pendingAdvisor) gets no Advisor record: the Coordinator adds her live (REQ-011/013).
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
      const reassignedAt = new Date(SEEDED_AT.getTime() + 19 * DAY);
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
  return `${records.length} advisors in the advising system, ${advisingStudents.length} assignments`;
}

// 6. Academic history; GPA, completed hours, standing and advising reasons are calculated from it.
// REQ-118: last Winter's standings are stored as already recorded for every advising student, so starting the server
// (whose hourly job records the latest finished semester) changes nothing and emails nobody. Pressing "Record
// standings" on the current term then counts this semester: a student already at 1 and still on probation reaches 2
// and gets the warning email; a student at 1 who is in good standing now goes back to 0.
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
    const summary = summarize(s, rows);
    await Student.updateOne(
      { _id: studentOf(s.email)._id },
      {
        $set: {
          ...summary,
          probationStreak: s.probationStreak ?? (s.probationLastSemester ? 1 : 0),
          lastStandingTerm: ctx.pastTerm._id,
          probationWarningSentAt: null,
        },
      },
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

// 7. Standard schedule templates (REQ-028), through the real service so every rule is checked.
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

// 8. The normal students' standard groups (REQ-030), through the real service (it takes the seats too).
async function standardGroups() {
  const assigned = normalStudents.filter((s) => s.groupNumber);
  for (const s of assigned) {
    await assignStudent(studentOf(s.email)._id, { term: ctx.term._id, groupNumber: s.groupNumber });
  }
  return `${assigned.length} normal students assigned, ${normalStudents.length - assigned.length} left to assign live`;
}

// 9. Whole-schedule swap requests in every status (REQ-035 to 039), through the real service.
async function swaps() {
  const term = String(ctx.term._id);
  const by = (swap) => normalStudents.find((s) => s.swap === swap);
  const other = (group) => (group === 1 ? 2 : 1);

  // Completed: the requester asks for the other group, the completer (who is in it) completes the request.
  const requester = by('requester');
  const completed = await createSwapRequest(userOf(requester.email), {
    term,
    desiredGroups: [other(requester.groupNumber)],
  });
  await completeSwapRequest(userOf(by('completer').email), completed._id);

  // Withdrawn: submitted, then withdrawn by the student.
  const withdrawer = by('withdrawn');
  const withdrawn = await createSwapRequest(userOf(withdrawer.email), {
    term,
    desiredGroups: [other(withdrawer.groupNumber)],
  });
  await withdrawSwapRequest(userOf(withdrawer.email), withdrawn._id);

  // Open: waits for a student of the desired group (Omar Sherif, Malak Adel or Hassan Mahmoud can complete it).
  const opener = by('open');
  const open = await createSwapRequest(userOf(opener.email), {
    term,
    desiredGroups: [other(opener.groupNumber)],
  });
  const openDoc = await SwapRequest.findById(open._id).lean();

  // Expired: the request was open when an earlier swap deadline passed, so the system closed it; the Administrator
  // extended the deadline afterwards (REQ-017), which never reopens a request. Stored directly, because the real
  // expiry needs a deadline in the past.
  const expirer = by('expired');
  const student = studentOf(expirer.email);
  const schedule = await Schedule.findOne({ student: student._id, term: ctx.term._id }).lean();
  const submittedAt = new Date(Date.now() - 20 * DAY);
  const expiredAt = new Date(Date.now() - 15 * DAY);
  const expired = await SwapRequest.create({
    student: student._id,
    term: ctx.term._id,
    schedule: schedule._id,
    fromGroup: schedule.groupNumber,
    desiredGroups: [other(schedule.groupNumber)],
    courseCodes: openDoc.courseCodes,
    status: SWAP_REQUEST_STATUS.EXPIRED,
    history: [
      {
        status: SWAP_REQUEST_STATUS.OPEN,
        by: userOf(expirer.email)._id,
        at: submittedAt,
        note: '',
      },
      {
        status: SWAP_REQUEST_STATUS.EXPIRED,
        by: null,
        at: expiredAt,
        note: 'The swap deadline passed',
      },
    ],
  });
  // createdAt and updatedAt are set on the collection itself (Mongoose keeps createdAt fixed).
  await SwapRequest.collection.updateOne(
    { _id: expired._id },
    { $set: { createdAt: submittedAt, updatedAt: expiredAt } },
  );
  await recomputeWorkflowState(student._id);
  await Notification.create({
    user: userOf(expirer.email)._id,
    type: 'swap',
    event: 'swap.expired',
    title: 'Swap request expired',
    message: 'Your swap request expired because the swap deadline passed.',
    ref: { kind: 'SwapRequest', id: expired._id },
    createdAt: expiredAt,
  });
  // A second open request, from the student whose earlier one expired: one open request can be completed live
  // (REQ-037) and the other withdrawn by its owner (REQ-039).
  const expiredOwner = by('expired');
  await createSwapRequest(userOf(expiredOwner.email), {
    term,
    desiredGroups: [other(expiredOwner.groupNumber)],
  });
  return '5 swap requests (2 open, completed, withdrawn, expired)';
}

// 9b. Smart Swap Marketplace (Sprint 3), through the real marketplace services (see `swapMarketCast` in data.js):
// two earlier matches (one completed, one declined), two pending matches for the Coordinator page, then the
// searching crowd that makes the live double switch and auto swap work. The marketplace sends no email.
async function swapMarketplace() {
  const term = String(ctx.term._id);
  const student = (market) => normalStudents.find((s) => s.market === market);
  const templates = new Map();
  const templateOf = async (groupNumber) => {
    if (templates.has(groupNumber)) return templates.get(groupNumber);
    const template = await ScheduleTemplate.findOne({
      term: ctx.term._id,
      major: 'CS',
      semester: 7,
      groupNumber,
      status: 'published',
    })
      .select('_id')
      .lean();
    if (!template) throw new Error(`CS 7 group ${groupNumber} has no published template`);
    templates.set(groupNumber, String(template._id));
    return String(template._id);
  };
  const join = async (market) => {
    const { wants, auto = [] } = swapMarketCast[market];
    const preferences = [];
    for (const group of wants) {
      preferences.push({ templateId: await templateOf(group), autoAccept: auto.includes(group) });
    }
    return createEntry(userOf(student(market).email), { term, preferences });
  };
  const pendingMatchOf = async (market) => {
    const match = await SwapMatch.findOne({
      status: 'pending',
      'members.student': studentOf(student(market).email)._id,
    }).lean();
    if (!match) throw new Error(`No pending marketplace match for ${student(market).fullName}`);
    return match._id;
  };

  // Declined: Nadine and Mazen are matched, Nadine declines and leaves, then Mazen leaves too.
  await join('cancelledA');
  await join('cancelledB');
  const declined = await pendingMatchOf('cancelledA');
  await declineMatch(userOf(student('cancelledA').email), declined, { keepSearching: false });
  await withdrawMyEntry(userOf(student('cancelledB').email), { term });

  // Completed: Seif (group 1) and Dina (group 2) swap.
  await join('swappedA');
  await join('swappedB');
  const swapped = await pendingMatchOf('swappedA');
  await confirmMatch(userOf(student('swappedA').email), swapped);
  await confirmMatch(userOf(student('swappedB').email), swapped);

  // Both happened two days ago.
  await backdateMarketplace([declined, swapped], MARKET_HISTORY_DAYS_AGO * DAY);

  // Two pending matches: a direct swap 20 <-> 21 that Ahmed has confirmed, and a double switch 18 -> 19 -> 20 where
  // Ziad switches without asking. They are made before the crowd joins, so they match only each other.
  await join('pairA');
  await join('pairB');
  await confirmMatch(userOf(student('pairA').email), await pendingMatchOf('pairA'));
  await join('cycleA');
  await join('cycleB');
  await join('cycleC');
  await pendingMatchOf('cycleA');

  // The searching crowd. Every one wants groups further down the order 2, 4 ... 12, 13 ... 21, 1 and nobody in group
  // 1 searches, so none of them matches; they joined over the last three days.
  const crowd = Object.keys(swapMarketCast).filter(
    (market) => swapMarketCast[market].state === 'searching',
  );
  const joined = [];
  for (const market of crowd) {
    const entry = await join(market);
    if (entry.status !== 'searching')
      throw new Error(
        `${student(market).fullName} matched while the seed was filling the marketplace`,
      );
    joined.push(entry._id);
  }
  await spreadJoinTimes(joined, 3 * DAY);

  const pending = await SwapMatch.countDocuments({ status: 'pending' });
  const searching = await SwapEntry.countDocuments({ status: 'searching' });
  if (pending !== 2 || searching !== crowd.length)
    throw new Error(
      `Expected 2 pending matches and ${crowd.length} searching students, found ${pending} and ${searching}`,
    );
  return `${crowd.length} students searching in 20 groups, 2 pending matches, 2 earlier matches (completed, declined)`;
}

// Spreads the join time of searching entries over the last `ms` (newest joined an hour ago), so the marketplace looks
// like it filled up over a few days. The order stays the order they joined in.
async function spreadJoinTimes(entryIds, ms) {
  const now = Date.now();
  const step = (ms - 60 * 60 * 1000) / Math.max(entryIds.length - 1, 1);
  for (const [index, id] of entryIds.entries()) {
    const at = new Date(now - ms + index * step);
    const entry = await SwapEntry.findById(id).lean();
    await SwapEntry.collection.updateOne(
      { _id: id },
      {
        $set: {
          createdAt: at,
          updatedAt: at,
          history: entry.history.map((h) => ({ ...h, at })),
        },
      },
    );
  }
}

// Moves the given matches, their members' entries and the notifications about them `ms` into the past.
async function backdateMarketplace(matchIds, ms) {
  const back = (date) => (date ? new Date(new Date(date).getTime() - ms) : date);
  for (const id of matchIds) {
    const match = await SwapMatch.findById(id).lean();
    await SwapMatch.collection.updateOne(
      { _id: match._id },
      {
        $set: {
          createdAt: back(match.createdAt),
          updatedAt: back(match.updatedAt),
          expiresAt: back(match.expiresAt),
          completedAt: back(match.completedAt),
          endedAt: back(match.endedAt),
          members: match.members.map((m) => ({ ...m, confirmedAt: back(m.confirmedAt) })),
        },
      },
    );
    for (const member of match.members) {
      const entry = await SwapEntry.findById(member.entry).lean();
      await SwapEntry.collection.updateOne(
        { _id: entry._id },
        {
          $set: {
            createdAt: back(entry.createdAt),
            updatedAt: back(entry.updatedAt),
            history: entry.history.map((h) => ({ ...h, at: back(h.at) })),
          },
        },
      );
      const recent = await Notification.find({ user: member.user, event: /^swapMarket\./ }).lean();
      for (const n of recent) {
        await Notification.collection.updateOne(
          { _id: n._id },
          { $set: { createdAt: back(n.createdAt), updatedAt: back(n.updatedAt) } },
        );
      }
    }
  }
}

// 10. Wallets with their earlier history (REQ-089); balances are calculated, never typed. The payments and refunds of
// this term are added by the real payment services in workflow.js.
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

// 11. Scheduling preferences (REQ-057), through the real service.
async function preferences() {
  const withPreferences = advisingStudents.filter((s) => s.preferences);
  for (const s of withPreferences) {
    await saveMyPreferences(userOf(s.email), { termId: String(ctx.term._id), ...s.preferences });
  }
  return `${withPreferences.length} preference sets`;
}

// Schedule agent (Sprint 3 extra feature): what seeds/21-schedule-agent-demo.seed.js adds on top of the students'
// records (see `agentDemoStudents` in data.js). Their preferences come from the preferences step.
async function scheduleAgentDemo() {
  const term = ctx.term;
  const coordinatorUser = userOf(coordinator.email);
  const done = [];
  for (const s of agentDemoStudents.filter((x) => x.agent)) {
    const student = studentOf(s.email);
    const advisorUser = userOf(advisors[s.advisor].email);

    // An approved extra-hours request whose payment choice is still pending (built like the dev seed builds it: the
    // request service needs a draft above the allowance, and the agent is what builds the draft).
    if (s.agent.extraHours) {
      const courses = s.agent.extraHours.map((code) => ctx.courses.get(code));
      const rate = EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
      const totalHours = courses.reduce((sum, c) => sum + c.creditHours, 0);
      const fresh = await Student.findById(student._id).lean();
      const picture = await hoursPicture(fresh, term);
      const { eligibility } = checkEligibility(fresh, picture, totalHours, { onRequest: false });
      const asked = new Date(Date.now() - 6 * DAY);
      const decided = new Date(Date.now() - 4 * DAY);
      const note = 'Approved: the student graduates soon and needs this course.';
      await ExtraHoursRequest.create({
        student: student._id,
        term: term._id,
        requestedBy: advisorUser._id,
        courses: courses.map((c) => ({
          course: c._id,
          courseCode: c.code,
          hours: c.creditHours,
          isRepeat: false,
          rate,
          subtotal: c.creditHours * rate,
        })),
        totalHours,
        totalCost: totalHours * rate,
        eligibility,
        status: EXTRA_HOURS_DECISION.APPROVED,
        decidedBy: coordinatorUser._id,
        decidedAt: decided,
        responseNote: note,
        settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
        history: [
          { status: EXTRA_HOURS_DECISION.PENDING, by: advisorUser._id, at: asked },
          { status: EXTRA_HOURS_DECISION.APPROVED, by: coordinatorUser._id, at: decided, note },
          { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: decided },
        ],
        createdAt: asked,
      });
      done.push(
        `${s.fullName}: approved extra hours for ${s.agent.extraHours.join(', ')}, payment pending`,
      );
    }

    // A removal of one mandatory course, requested by the advisor and approved by the Coordinator (REQ-064, 069).
    if (s.agent.removal) {
      const created = await createRemovalRequest(advisorUser, {
        studentId: s.studentId,
        termId: String(term._id),
        courseCode: s.agent.removal,
        reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
        note: 'First makeup applies: the course was marked mandatory by mistake.',
      });
      await decideRemovalRequest(coordinatorUser, created.id, {
        decision: 'approved',
        note: 'Approved.',
      });
      done.push(`${s.fullName}: removal of ${s.agent.removal} approved`);
    }

    // Every slot of the mandatory course is full: it has one group, so no legal schedule can include it.
    if (s.agent.fullCourse) {
      const offering = await Offering.findOne({
        course: ctx.courses.get(s.agent.fullCourse)._id,
        term: term._id,
      });
      if (!offering) throw new Error(`${s.agent.fullCourse} is not offered this term`);
      for (const slot of offering.slots) slot.assignedCount = slot.maxCapacity;
      await offering.save();
      done.push(`${s.fullName}: every ${s.agent.fullCourse} slot is full`);
    }
    await recomputeWorkflowState(student._id);
  }
  return `${agentDemoStudents.length} schedule-agent students (${done.join('; ')})`;
}

// Last: a welcome notification for everybody (read), under the notifications the real services created above (unread).
async function welcomeNotifications() {
  const createdAt = new Date(Date.now() - 30 * DAY);
  const everyone = [...staffAccounts, ...normalStudents, ...advisingStudents];
  await Notification.insertMany(
    everyone.map((account) => ({
      user: userOf(account.email)._id,
      type: 'general',
      title: `Welcome to ${APP_NAME}`,
      message: 'Your account is ready. Your details are on the My profile page.',
      isRead: true,
      readAt: createdAt,
      createdAt,
    })),
  );
  return `${everyone.length} welcome notifications, ${await Notification.countDocuments({ isRead: false })} unread from the workflows`;
}

// REQ-121: the advising deadline is inside the reminder window, so the real job sends each advisor with an open
// schedule, and the Coordinator, their reminder now (starting the server later sends no second one).
async function deadlineReminders() {
  const { sent } = await runAdvisingDeadlineReminders(new Date());
  if (!sent)
    throw new Error(
      'The advising-deadline reminder job sent nothing: is the deadline within 7 days?',
    );
  return `${sent} advising-deadline reminders`;
}

export const steps = [
  ['accounts', accounts],
  ['catalogue', catalogue],
  ['term and offerings', termAndOfferings],
  ['last Winter (REQ-024 source)', lastWinter],
  ['advisors and assignments', advising],
  ['academic history and probation counters', academicHistory],
  ['schedule templates', standardTemplates],
  ['standard group assignment', standardGroups],
  ['swap requests', swaps],
  ['swap marketplace', swapMarketplace],
  ['wallets', wallets],
  ['preferences', preferences],
  ...workflowSteps,
  ['schedule agent demo (Sprint 3)', scheduleAgentDemo],
  ...datingSteps,
  ['welcome notifications', welcomeNotifications],
  ['advising-deadline reminders', deadlineReminders],
];

// Used by the runner's summary.
export { ROLES };
