// Evaluation DB: every account, profile and scenario the evaluation needs. Pure data, no database.
//
// Counts follow the workbook's Evaluation DB sheet exactly: 1 administrator, 1 coordinator, 5 advisors in the advising
// system, 10 advising students (student ID, full name, GPA, faculty MET, major, standing, semester, active/inactive),
// every CS and DMET course and 10 electives. Normal students are not limited by the sheet; they are here for the
// standard schedules and the whole-schedule swaps.
//
// Two real inboxes, for the requirements that send EMAIL (REQ-002 password reset, REQ-013 advisor added or removed,
// REQ-118 probation warning). Every other address is invented and receives nothing useful:
//   khalid.khedr@student.guc.edu.eg   an advising student on probation for one semester already, so "Record standings"
//                                     on the current term sends him the REQ-118 warning; also the REQ-002 reset demo.
//   hadwa.hassan@guc.edu.eg           an Advisor ACCOUNT that is NOT in the advising system yet. Nothing is emailed to
//                                     her by the seed or at start-up. Adding her on the Advisors page (REQ-011) sends
//                                     the "added" email, removing her (REQ-012) the "removed" one (REQ-013).
// Names, student IDs, grades and amounts are invented evaluation data, not real students.
import { ROLES } from '../../src/config/constants.js';

export const EVAL_DB_HINT = 'eval'; // the runner refuses a database whose name does not contain this

// ---------------------------------------------------------------------------------------------
// Terms. The deadlines are counted from the moment the seed runs, so they are always still ahead:
//   advising deadline  in 6 days  (inside the 7-day window of the REQ-121 reminder, so reminders exist at once)
//   swap deadline      in 10 days
// Seed again on the evaluation day (or the day before). If a deadline does pass, the Administrator moves it on the
// Academic terms page (REQ-017).
// ---------------------------------------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;
export const ADVISING_DEADLINE_IN_DAYS = 6;
export const SWAP_DEADLINE_IN_DAYS = 10;

// 23:59 Cairo time (21:59 UTC in winter) on the day `days` days after `from`.
const endOfDayIn = (from, days) => {
  const date = new Date(from.getTime() + days * DAY);
  date.setUTCHours(21, 59, 0, 0);
  return date;
};
const later = (a, b) => (a.getTime() > b.getTime() ? a : b);

export function buildEvalTerm(now = new Date()) {
  const advisingDeadline = endOfDayIn(now, ADVISING_DEADLINE_IN_DAYS);
  const swapDeadline = endOfDayIn(now, SWAP_DEADLINE_IN_DAYS);
  // Teaching must still be running at both deadlines (REQ-016 date rules), whenever the seed is run.
  const teachingEnd = later(
    new Date('2027-01-07T17:15:00+02:00'),
    new Date(swapDeadline.getTime() + 14 * DAY),
  );
  const termEnd = later(
    new Date('2027-01-28T17:00:00+02:00'),
    new Date(teachingEnd.getTime() + 14 * DAY),
  );
  return {
    academicYear: '2026/2027',
    season: 'Winter',
    termStart: new Date('2026-09-19T09:00:00+03:00'),
    teachingStart: new Date('2026-09-26T08:15:00+03:00'),
    swapDeadline,
    advisingDeadline,
    teachingEnd,
    termEnd,
  };
}
// The term being advised during the evaluation.
export const evalTerm = buildEvalTerm();

// Last year's Winter term: finished, with a few offerings. It is the source for duplicating offerings (REQ-024) and
// the last semester whose standings were recorded (REQ-118).
export const pastTerm = {
  academicYear: '2025/2026',
  season: 'Winter',
  termStart: new Date('2025-09-20T09:00:00+03:00'),
  teachingStart: new Date('2025-09-27T08:15:00+03:00'),
  swapDeadline: new Date('2025-10-11T23:59:00+03:00'),
  advisingDeadline: new Date('2025-10-18T23:59:00+03:00'),
  teachingEnd: new Date('2026-01-08T17:15:00+02:00'),
  termEnd: new Date('2026-01-29T17:00:00+02:00'),
};

// ---------------------------------------------------------------------------------------------
// Staff. Every account's email is the person's name (first.last@guc.edu.eg), like the students'.
// ---------------------------------------------------------------------------------------------
const staffEmail = (fullName) => `${fullName.toLowerCase().replace(/\s+/g, '.')}@guc.edu.eg`;
export const administrator = {
  email: 'amira.mansour@guc.edu.eg',
  fullName: 'Amira Mansour',
  role: ROLES.ADMINISTRATOR,
};
export const coordinator = {
  email: 'karim.lotfy@guc.edu.eg',
  fullName: 'Karim Lotfy',
  role: ROLES.COORDINATOR,
};
// The 5 advisors in the advising system. Mona Sherif has no active student, so assigning one to her (REQ-014) shows
// the REQ-119 notification on a clean inbox.
export const advisors = [
  'Hana Adel',
  'Omar Fathy',
  'Salma Nabil',
  'Youssef Ramy',
  'Mona Sherif',
].map((fullName) => ({ email: staffEmail(fullName), fullName, role: ROLES.ADVISOR }));
const [HANA, OMAR, SALMA, YOUSSEF, MONA] = [0, 1, 2, 3, 4];
// An advisor account that is not in the advising system yet (see the top of this file). A real inbox.
export const pendingAdvisor = {
  email: 'hadwa.hassan@guc.edu.eg',
  fullName: 'Hadwa Hassan',
  role: ROLES.ADVISOR,
};
export const staffAccounts = [administrator, coordinator, ...advisors, pendingAdvisor];

// ---------------------------------------------------------------------------------------------
// Smart Swap Marketplace (Sprint 3). CS 7 has 21 groups: 20 published with the same courses (every group but 3, the
// draft of REQ-028), so a group-1 student picks from a list of 20. The seed fills the marketplace through the real
// services (no email is sent) so that the live demo goes exactly one way:
//   - Groups 2 and 4 to 12 (the first ten in the list): each has ONE searcher who wants a group from 13 to 21, and every
//     group from 13 to 21 has a searcher who wants group 1 with Auto switch on. A group-1 student who picks any of
//     these closes a DOUBLE SWITCH: the group-1 searcher is already confirmed automatically, the student confirms, then
//     the searcher of the picked group (named by the runner) logs in and confirms, and all three move.
//   - Groups 13 to 21: a group-1 student who picks one with Auto switch on is swapped AT ONCE (a direct swap where both
//     sides switch without asking). Without Auto switch it is a direct swap they confirm once.
//   - Nothing else can match: every searching student wants a group further down this order:
//     2, 4 ... 12, then 13 ... 21, then 1, and nobody in group 1 is searching. So no match forms until a group-1
//     student joins live.
//   - For a full Coordinator page: one direct swap waiting on one student, one double switch waiting on two (both
//     pending: run the seed on the day of the demo, a match expires after 24 hours), one completed and one declined
//     match from two days ago, and the searching crowd.
//   wants   the groups the student ranks, in order (null = joins live, nothing seeded)
//   auto    groups with Auto switch on
//   state   what the seed leaves: searching | pending | completed | withdrawn | none (not in the marketplace)
// ---------------------------------------------------------------------------------------------
export const SWAP_MARKET_GROUPS = 21;
export const DOUBLE_SWITCH_GROUPS = [2, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const DIRECT_SWAP_GROUPS = [13, 14, 15, 16, 17, 18, 19, 20, 21];
// The group-13 to 21 group each double-switch searcher wants first (12 shares 13, which has two searchers).
export const viaGroupOf = (group) =>
  DIRECT_SWAP_GROUPS[DOUBLE_SWITCH_GROUPS.indexOf(group) % DIRECT_SWAP_GROUPS.length];

// The searching crowd and the two pending matches: [fullName, studentId, group, market, wants, auto].
const CROWD = [
  // One searcher per double-switch group: wants a group from 13 to 21 (some rank lower groups too).
  ['Hazem Mostafa', '58-10102', 2, 'via-2', [13]],
  ['Rana Sameh', '58-10105', 4, 'via-4', [14]],
  ['Karim Fouad', '58-10112', 5, 'via-5', [15]],
  ['Salma Tarek', '58-10113', 6, 'via-6', [16, 4]],
  ['Youssef Nabil', '58-10114', 7, 'via-7', [17]],
  ['Habiba Samy', '58-10115', 8, 'via-8', [18]],
  ['Ali Hamdy', '58-10116', 9, 'via-9', [19, 5, 2]],
  ['Laila Fahmy', '58-10117', 10, 'via-10', [20]],
  ['Mohamed Ehab', '58-10118', 11, 'via-11', [21]],
  ['Nourhan Saad', '58-10119', 12, 'via-12', [13, 7]],
  // One searcher per group from 13 to 21 (two in 13) who wants group 1 with Auto switch on.
  ['Nada Kamal', '58-10103', 13, 'toOne-13', [1], [1]],
  ['Malak Sobhy', '58-10120', 13, 'toOne-13b', [1], [1]],
  ['Adam Wael', '58-10107', 14, 'toOne-14', [1, 13], [1]],
  ['Hassan Gaber', '58-10121', 15, 'toOne-15', [1], [1]],
  ['Menna Ayman', '58-10122', 16, 'toOne-16', [1, 14], [1]],
  ['Khaled Ramy', '58-10123', 17, 'toOne-17', [1], [1]],
  ['Farah Ezzat', '58-10124', 18, 'toOne-18', [1], [1]],
  ['Amr Ashraf', '58-10125', 19, 'toOne-19', [1], [1]],
  ['Rokaya Hamed', '58-10126', 20, 'toOne-20', [1], [1]],
  ['Mostafa Galal', '58-10127', 21, 'toOne-21', [1], [1]],
  // More searchers, each wanting groups further down the order only.
  ['Ibrahim Zaki', '58-10128', 12, 'crowd-1', [8, 4]],
  ['Shahd Lotfy', '58-10129', 11, 'crowd-2', [5]],
  ['Abdelrahman Osman', '58-10130', 9, 'crowd-3', [6, 2]],
  ['Hagar Mounir', '58-10131', 7, 'crowd-4', [2]],
  ['Marwan Saleh', '58-10132', 10, 'crowd-5', [9, 7, 4]],
  ['Aya Refaat', '58-10133', 17, 'crowd-6', [14, 13]],
  ['Belal Shawky', '58-10134', 16, 'crowd-7', [13]],
  ['Nesma Fekry', '58-10135', 15, 'crowd-8', [14]],
  // A pending direct swap (Ahmed has confirmed, Jana has not) and a pending double switch (Ziad auto, the others not).
  ['Ahmed Gamal', '58-10136', 20, 'pairA', [21]],
  ['Jana Wagdy', '58-10137', 21, 'pairB', [20]],
  ['Ziad Hesham', '58-10138', 18, 'cycleA', [19], [19]],
  ['Mariam Adel', '58-10139', 19, 'cycleB', [20]],
  ['Omar Magdy', '58-10140', 20, 'cycleC', [18]],
];

function swapMarketCrowdStudents() {
  return CROWD.map(([fullName, studentId, groupNumber, market]) => ({
    fullName,
    studentId,
    major: 'CS',
    currentSemester: 7,
    groupNumber,
    market,
  }));
}

const crowdStory = (market, group, wants, auto = []) => {
  const list = wants.map((g) => `${g}${auto.includes(g) ? ' (auto)' : ''}`).join(', ');
  if (market.startsWith('via-'))
    return `Searching for ${list}: confirms the double switch when a group-1 student picks group ${group}`;
  if (market.startsWith('toOne-'))
    return `Searching for ${list}: the automatic side of every swap through group ${group}`;
  if (market.startsWith('pair'))
    return `Pending direct swap 20 <-> 21 (${market === 'pairA' ? 'confirmed' : 'not answered'})`;
  if (market.startsWith('cycle'))
    return `Pending double switch 18 -> 19 -> 20 (${market === 'cycleA' ? 'auto' : 'not answered'})`;
  return `Searching for ${list}`;
};

export const swapMarketCast = {
  demo: {
    wants: null,
    story:
      "DOUBLE SWITCH: joins live and picks any of groups 2, 4 to 12; confirms, then that group's searcher confirms",
  },
  auto: {
    wants: null,
    story: 'AUTO SWAP: joins live, picks any of groups 13 to 21 with Auto switch on: moved at once',
  },
  spare: {
    wants: null,
    story: 'Spare group-1 student: a second run of either demo, or to decline a match',
  },
  swappedA: {
    wants: [2],
    state: 'completed',
    story: 'History: swapped from group 1 to 2 two days ago',
  },
  swappedB: {
    wants: [1],
    state: 'completed',
    story: 'History: swapped from group 2 to 1 two days ago',
  },
  cancelledA: {
    wants: [4],
    state: 'withdrawn',
    story: 'History: declined a match two days ago and left',
  },
  cancelledB: {
    wants: [1],
    state: 'withdrawn',
    story: 'History: his match was declined, then he left too',
  },
  ...Object.fromEntries(
    CROWD.map(([, , group, market, wants, auto = []]) => [
      market,
      {
        wants,
        auto,
        state: /^(pair|cycle)/.test(market) ? 'pending' : 'searching',
        story: crowdStory(market, group, wants, auto),
      },
    ]),
  ),
};

// ---------------------------------------------------------------------------------------------
// Normal students. CS 7 has 20 published groups (all but 3) with the same courses, so its students can swap (REQ-034 to 039).
//   swap      what the seed does with the student's swap request (built through the real swap service):
//             open        a request that is still open (group 2 asking for group 1)
//             requester   submitted a request that `completer` then completed: both moved group
//             completer   completed the requester's request
//             withdrawn   submitted a request and withdrew it
//             expired     a request that expired at an earlier swap deadline (the deadline was extended afterwards)
//   group     null = not assigned yet: the Coordinator assigns the student live (REQ-030)
// ---------------------------------------------------------------------------------------------
export const normalStudents = [
  {
    fullName: 'Nour Hossam',
    studentId: '58-10002',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 2,
    swap: 'open',
  },
  {
    fullName: 'Omar Sherif',
    studentId: '58-10003',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
  },
  {
    fullName: 'Salma Yasser',
    studentId: '58-10004',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    swap: 'requester',
  },
  {
    fullName: 'Hassan Mahmoud',
    studentId: '58-10005',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 2,
    swap: 'completer',
  },
  {
    fullName: 'Malak Adel',
    studentId: '58-10006',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    swap: 'withdrawn',
  },
  {
    fullName: 'Youssef Tarek',
    studentId: '58-10007',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 2,
    swap: 'expired',
  },
  {
    fullName: 'Mariam Fouad',
    studentId: '58-10008',
    major: 'DMET',
    currentSemester: 7,
    groupNumber: 1,
  },
  {
    fullName: 'Ali Samy',
    studentId: '58-10009',
    major: 'CS',
    currentSemester: 7,
    groupNumber: null,
  },
  {
    fullName: 'Hana Ashraf',
    studentId: '61-10010',
    major: 'CS',
    currentSemester: 5,
    groupNumber: null,
  },
  // The Smart Swap Marketplace (Sprint 3), all CS 7: the people the demo is done with and the earlier history.
  // The crowd of searching students is `swapMarketCrowd` below (added to this list after it).
  {
    fullName: 'Rawan Hany',
    studentId: '58-10101',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    market: 'demo',
  },
  {
    fullName: 'Tamer Adel',
    studentId: '58-10104',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    market: 'auto',
  },
  {
    fullName: 'Yara Nabil',
    studentId: '58-10106',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    market: 'spare',
  },
  {
    fullName: 'Seif Hassan',
    studentId: '58-10108',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    market: 'swappedA',
  },
  {
    fullName: 'Dina Magdy',
    studentId: '58-10109',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 2,
    market: 'swappedB',
  },
  {
    fullName: 'Nadine Fathy',
    studentId: '58-10110',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
    market: 'cancelledA',
  },
  {
    fullName: 'Mazen Ali',
    studentId: '58-10111',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 4,
    market: 'cancelledB',
  },
  ...swapMarketCrowdStudents(),
].map((s) => ({
  ...s,
  email: `${s.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
  role: ROLES.NORMAL_STUDENT,
}));

export const MARKET_HISTORY_DAYS_AGO = 2;

// ---------------------------------------------------------------------------------------------
// The 10 advising students. What each one is for is in `story`; the steps that build it are in workflow.js.
//   profile      grade pattern of passed courses (GPA and standing are CALCULATED from the records)
//   events       what happened to one course's regular attempt:
//                failed | unattended | first_makeup | second_makeup | summer (failed in Spring, passed in Summer)
//   transfer     the advising reason "Transfer" (cannot be derived from grades)
//   probationLastSemester  on probation last semester and in good standing now: recording the standings resets the counter
//   previousAdvisor  index of an earlier advisor (a closed assignment row = reassignment history, REQ-014)
//   daysAgo      how many days ago the student's requests and schedule actions are dated (for the date filters)
//   group        the cohort group whose slots the draft uses
//   mandatory    failed courses offered this term, chosen first as mandatory courses (REQ-063)
//   courses      the courses taken from the student's own cohort ('cohort' = all of them)
//   extraCourses courses of other cohorts added on top, still inside the allowance
//   paidCourses  courses above the allowance: added only after their extra-hours request is paid or deferred
// ---------------------------------------------------------------------------------------------
export const advisingStudents = [
  {
    key: 'jana',
    fullName: 'Jana Osama',
    studentId: '55-14408',
    major: 'CS',
    currentSemester: 8,
    active: true,
    advisor: MONA,
    profile: 'strong',
    transfer: true,
    events: {},
    story:
      'Not Started. Eligible for the bachelor project (REQ-059/060) and a clean student for a new draft (REQ-062).',
  },
  {
    key: 'khalid',
    fullName: 'Khalid Khedr',
    email: 'khalid.khedr@student.guc.edu.eg', // real inbox
    studentId: '58-10001',
    major: 'CS',
    currentSemester: 7,
    active: true,
    advisor: HANA,
    profile: 'weak',
    probationStreak: 1, // on probation last semester too: the next recorded semester sends the REQ-118 email
    events: { 'CSEN 501': 'failed' },
    daysAgo: 2,
    group: 1,
    mandatory: ['CSEN 501'],
    courses: ['CSEN 701'],
    story:
      'Pending Approval: an unfinished draft with the mandatory course CSEN 501 and a pending request to remove it (REQ-063 to 069), and a pending exit-exam request for it (REQ-109). On probation, so 21 hours and no extra hours (REQ-059/083). Real inbox for REQ-118.',
    preferences: {
      items: [
        { type: 'desiredDayOff', day: 'Thursday' },
        { type: 'avoidedTimeRange', startTime: '15:45', endTime: '17:15' },
        { type: 'preferredGroup', groupNumber: 1 },
      ],
      note: 'I work part time on Thursdays, so a free Thursday would help a lot.',
    },
  },
  {
    key: 'ahmed',
    fullName: 'Ahmed Hassan',
    studentId: '58-10231',
    major: 'CS',
    currentSemester: 7,
    active: true,
    advisor: HANA,
    profile: 'average',
    events: { 'CSEN 602': 'failed', 'CSEN 604': 'summer', 'MNGT 601': 'first_makeup' },
    daysAgo: 9,
    group: 2,
    courses: 'cohort',
    story:
      'Ready for Student Review with slot-change requests in every status, three still pending (REQ-040 to 048); one alternative tutorial group is full. A rejected mandatory-removal request, a rejected and a pending extra-hours request (REQ-087, 096) and a pending exit-exam request (REQ-109/115).',
    preferences: {
      items: [
        { type: 'preferredDay', day: 'Sunday' },
        { type: 'preferredDay', day: 'Monday' },
        { type: 'avoidedDay', day: 'Saturday' },
      ],
      note: '',
    },
    wallet: [
      [
        '2026-06-03T10:00:00+03:00',
        'credit',
        2400,
        'Refund of extra hours payment, Spring 2025/2026',
      ],
      ['2026-06-15T12:30:00+03:00', 'debit', 1600, 'Extra hours payment, Summer 2025/2026'],
      [
        '2026-07-01T09:00:00+03:00',
        'credit',
        1000,
        'Refund of extra hours payment, Summer 2025/2026',
      ],
    ],
  },
  {
    key: 'mostafa',
    fullName: 'Mostafa Adel',
    studentId: '61-12094',
    major: 'DMET',
    currentSemester: 5,
    active: true,
    advisor: OMAR,
    previousAdvisor: SALMA,
    profile: 'average',
    transfer: true,
    events: { 'ELCT 401': 'second_makeup', 'COMM 401': 'unattended' },
    daysAgo: 4,
    group: 1,
    courses: 'cohort',
    story:
      'Awaiting Payment Choice: an approved extra-hours request (REQ-088, 090 to 093) with one declined card attempt to retry, and enough in the wallet to pay.',
    preferences: {
      items: [
        { type: 'preferredTimeRange', startTime: '08:15', endTime: '13:15' },
        { type: 'preferredGroup', groupNumber: 1, courseCode: 'DMET 502', slotType: 'lab' },
      ],
      note: 'Transferred last year; I prefer morning slots.',
    },
    wallet: [
      [
        '2026-06-20T11:00:00+03:00',
        'credit',
        5000,
        'Refund of extra hours payment, Spring 2025/2026',
      ],
    ],
  },
  {
    key: 'farida',
    fullName: 'Farida Samir',
    studentId: '61-13310',
    major: 'CS',
    currentSemester: 5,
    active: true,
    advisor: SALMA,
    profile: 'average',
    transfer: true,
    probationLastSemester: true,
    events: { 'CSEN 403': 'failed' },
    daysAgo: 6,
    group: 2,
    courses: 'cohort',
    paidCourses: ['HUMA 1001'],
    story:
      'Deferred to Next Installment: a draft with extra hours deferred to the next installment (REQ-092, 094) and a withdrawn request (REQ-096). A pending cancellation of the deferred charge after a rejected one (REQ-102), a pending mandatory-removal request (REQ-069) and a rejected exit-exam request (REQ-115). Probation counter resets when standings are recorded.',
    preferences: {
      items: [{ type: 'avoidedTimeRange', day: 'Wednesday', startTime: '13:45', endTime: '17:15' }],
      note: 'Training on Wednesday afternoons.',
    },
  },
  {
    key: 'mariam',
    fullName: 'Mariam Khaled',
    studentId: '61-11872',
    major: 'CS',
    currentSemester: 5,
    active: true,
    advisor: OMAR,
    profile: 'strong',
    transfer: true,
    events: {},
    daysAgo: 8,
    group: 1,
    courses: 'cohort',
    paidCourses: ['CSEN 703'],
    story:
      'Reopened: extra hours paid by card (receipt, REQ-094) with a pending cancellation request (an earlier one withdrawn, REQ-102); processed and reopened twice (REQ-082). Decided slot-change requests of a second advisor.',
    wallet: [
      [
        '2026-06-25T08:45:00+03:00',
        'credit',
        800,
        'Refund of extra hours payment, Spring 2025/2026',
      ],
    ],
  },
  {
    key: 'tarek',
    fullName: 'Tarek Wael',
    studentId: '58-13562',
    major: 'DMET',
    currentSemester: 7,
    active: true,
    advisor: SALMA,
    profile: 'average',
    events: { 'ENGD 301': 'unattended', 'CSEN 202': 'first_makeup' },
    daysAgo: 1,
    group: 1,
    courses: 'cohort',
    story:
      'Pending Approval: a complete draft with two extra-hours requests waiting for the Coordinator (REQ-083 to 087; the advisor can withdraw one, REQ-096). An approved mandatory-removal request.',
  },
  {
    key: 'layla',
    fullName: 'Layla Magdy',
    studentId: '55-09841',
    major: 'CS',
    currentSemester: 9,
    active: true,
    advisor: YOUSSEF,
    profile: 'strong',
    transfer: true,
    events: {},
    daysAgo: 11,
    group: 1,
    courses: 'cohort',
    extraCourses: ['CSEN 911'],
    story:
      'Processed (version 2: processed, reopened, processed again). A refunded extra-hours payment (REQ-102). Graduation plans: two submitted (Hana Adel, Mona Sherif), one private draft, one rejected back to its advisor (REQ-103 to 113).',
    wallet: [
      [
        '2026-06-28T13:15:00+03:00',
        'credit',
        7000,
        'Refund of extra hours payment, Spring 2025/2026',
      ],
    ],
  },
  {
    key: 'kareem',
    fullName: 'Kareem Tamer',
    studentId: '55-09977',
    major: 'DMET',
    currentSemester: 9,
    active: true,
    advisor: YOUSSEF,
    profile: 'average',
    events: { 'CSEN 602': 'failed', 'DMET 602': 'first_makeup', 'DMET 601': 'first_makeup' },
    daysAgo: 13,
    group: 1,
    courses: 'cohort',
    extraCourses: ['DMET 911'],
    story:
      'Processed by the Coordinator, reopened and processed again by his advisor. An approved exit exam for CSEN 602 and an ACCEPTED graduation plan he can see (REQ-109, 113 to 115). A cancelled deferred charge (REQ-102). A new approved request awaiting payment with too little in the wallet and a declined card attempt (REQ-091, 093).',
    wallet: [
      [
        '2026-07-10T10:30:00+03:00',
        'credit',
        1500,
        'Refund of extra hours payment, Summer 2025/2026',
      ],
    ],
  },
  {
    key: 'ziad',
    fullName: 'Ziad Emad',
    studentId: '64-13695',
    major: 'DMET',
    currentSemester: 4,
    active: false,
    advisor: MONA,
    profile: 'weak',
    probationStreak: 1,
    events: { 'MATH 301': 'failed', 'ELCT 301': 'failed' },
    story:
      'INACTIVE account (REQ-010): cannot log in, history kept. On probation, but skipped by the warning email.',
  },
].map((s) => ({
  ...s,
  email: s.email ?? `${s.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
  role: ROLES.ADVISING_STUDENT,
}));

export const studentByKey = (key) => {
  const student = advisingStudents.find((s) => s.key === key);
  if (!student) throw new Error(`No evaluation advising student "${key}"`);
  return student;
};

// ---------------------------------------------------------------------------------------------
// Schedule agent (Sprint 3 extra feature): the six cases of seeds/21-schedule-agent-demo.seed.js, rebuilt on the
// evaluation term (same names and student IDs). They are advising students of Hana Adel with no draft yet, so the
// advisor opens each one in the draft editor and lets the agent build it. They are kept OUT of `advisingStudents`:
// the Evaluation DB sheet asks for exactly 10 advising students, and the runner still checks those 10.
//   agent.extraHours   an approved extra-hours request for these courses, its payment choice still pending
//   agent.removal      a removal of this mandatory course, requested by the advisor and approved by the Coordinator
//   agent.fullCourse   every slot of this course (it has one group) is full, so no legal schedule exists (capacity)
// Mandatory hours = failed or unattended courses offered this Winter. Allowance: 28 in semester 7, 24 from semester 8,
// 25% less on probation (GPA 3.7 or worse).
// ---------------------------------------------------------------------------------------------
export const agentDemoStudents = [
  {
    key: 'omarKhairy',
    fullName: 'Omar Khairy',
    studentId: '64-14003',
    major: 'CS',
    currentSemester: 7,
    active: true,
    advisor: HANA,
    profile: 'average',
    events: { 'CSEN 501': 'failed', 'CSEN 301': 'unattended' },
    preferences: {
      items: [
        { type: 'desiredDayOff', day: 'Thursday' },
        { type: 'avoidedTimeRange', day: 'Tuesday', startTime: '13:45', endTime: '17:15' },
        { type: 'preferredGroup', groupNumber: 1, courseCode: 'CSEN 501', slotType: 'lecture' },
      ],
      note: 'I work on Tuesday afternoons, so I cannot attend classes after 13:00 on Tuesdays.',
    },
    story:
      'Agent: 2 mandatory courses that fit (CSEN 501 failed, CSEN 301 unattended, 12 h of 28), eligible courses to add, 3 ranked preferences and a note.',
  },
  {
    key: 'mostafaNabil',
    fullName: 'Mostafa Nabil',
    studentId: '64-14005',
    major: 'CS',
    currentSemester: 9,
    active: true,
    advisor: HANA,
    profile: 'average',
    events: { 'CSEN 701': 'failed' },
    agent: { extraHours: ['CSEN 911'] },
    story:
      'Agent: 1 mandatory course (CSEN 701) and an APPROVED extra-hours request for CSEN 911 whose payment choice is still pending.',
  },
  {
    key: 'nadaHesham',
    fullName: 'Nada Hesham',
    studentId: '64-14006',
    major: 'CS',
    currentSemester: 7,
    active: true,
    advisor: HANA,
    profile: 'average',
    events: { 'CSEN 501': 'failed', 'CSEN 503': 'failed' },
    agent: { removal: 'CSEN 503' },
    story:
      'Agent: 2 failed courses, but the removal of CSEN 503 was APPROVED, so only CSEN 501 is mandatory.',
  },
  {
    key: 'hazemMansour',
    fullName: 'Hazem Mansour',
    studentId: '68-10001',
    major: 'CS',
    currentSemester: 9,
    active: true,
    advisor: HANA,
    profile: 'average',
    // every CS 5 course: 28 hours, from a cohort with 2 groups so the search stays quick
    events: {
      'MATH 501': 'failed',
      'DMET 501': 'failed',
      'CSEN 501': 'failed',
      'CSEN 502': 'failed',
      'CSEN 503': 'failed',
      'CSEN 605': 'failed',
    },
    story:
      'Agent: 28 mandatory hours, above his 24-hour allowance; he graduates within a year, so extra hours are possible (REQ-083).',
  },
  {
    key: 'sherifGalal',
    fullName: 'Sherif Galal',
    studentId: '68-10005',
    major: 'CS',
    currentSemester: 9,
    active: true,
    advisor: HANA,
    profile: 'weak',
    // 20 hours of CS 5 and 2 of CS 3: 22 hours
    events: {
      'MATH 501': 'failed',
      'CSEN 501': 'failed',
      'CSEN 502': 'failed',
      'CSEN 503': 'failed',
      'RPW 401': 'failed',
    },
    story:
      'Agent: 22 mandatory hours, above his allowance on PROBATION (18): no extra hours, so the agent suggests a removal.',
  },
  {
    key: 'hanaSobhy',
    fullName: 'Hana Sobhy',
    studentId: '67-20005',
    major: 'CS',
    currentSemester: 10,
    active: true,
    advisor: HANA,
    profile: 'average',
    events: { 'CSEN 903': 'failed' },
    agent: { fullCourse: 'CSEN 903' },
    story:
      'Agent: the mandatory course CSEN 903 has one group and it is FULL: no legal schedule (capacity).',
  },
].map((s) => ({
  ...s,
  email: `${s.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
  role: ROLES.ADVISING_STUDENT,
}));

// ---------------------------------------------------------------------------------------------
// Extra-hours requests (REQ-083 to 102), in the order the seed makes them. Every one goes through the real services
// (request, decision, payment choice, payment or deferral, refund or cancellation); only the two card results are
// stored directly, because the seed cannot type a card at the gateway.
//   outcome   rejected | withdrawn | pending | awaiting (approved, one declined card attempt) |
//             paid_card | deferred | refunded (paid from the wallet, then refunded) | cancelled (deferred, then cancelled)
//   pendingCancellation   optional: the student's reason for a cancellation request left pending (REQ-102)
// ---------------------------------------------------------------------------------------------
export const extraHoursPlan = [
  {
    student: 'ahmed',
    courses: ['CSEN 911', 'CSEN 914'],
    outcome: 'rejected',
    note: 'Rejected: the student still has a failed course to repeat first.',
  },
  // Three pending requests, so the Coordinator can approve one, reject one and the advisor withdraw one (REQ-087, 096)
  { student: 'tarek', courses: ['DMET 911', 'HUMA 1001'], outcome: 'pending' },
  { student: 'tarek', courses: ['CSEN 1004'], outcome: 'pending' },
  { student: 'ahmed', courses: ['CSEN 911', 'HUMA 1001'], outcome: 'pending' },
  {
    student: 'mostafa',
    courses: ['CSEN 701'],
    outcome: 'awaiting',
    note: 'Approved: the student is on track.',
  },
  { student: 'farida', courses: ['CSEN 703'], outcome: 'withdrawn' },
  {
    student: 'farida',
    courses: ['HUMA 1001'],
    outcome: 'deferred',
    note: 'Approved: one humanities course above the allowance.',
    // REQ-102: a cancellation she asked for earlier was rejected; she asked again and it waits for a decision
    cancellationHistory: [
      {
        reason: 'I might drop HUMA 1001.',
        decision: 'rejected',
        note: 'Rejected: the course has already started.',
      },
    ],
    pendingCancellation: 'I am dropping HUMA 1001, so I no longer need the deferred charge.',
  },
  {
    student: 'mariam',
    courses: ['CSEN 703'],
    outcome: 'paid_card',
    note: 'Approved: strong record, one course above the allowance.',
    // REQ-102: she asked once and withdrew it, then asked again; that request waits for the Coordinator or Administrator
    cancellationHistory: [{ reason: 'I may not need CSEN 703 this term.', decision: 'withdrawn' }],
    pendingCancellation:
      'I want to take CSEN 703 next term instead, so I no longer need these extra hours.',
  },
  {
    student: 'layla',
    courses: ['CSEN 912', 'DMET 911'],
    outcome: 'refunded',
    note: 'Approved: graduating this year.',
    reason: 'The student dropped both electives before the first lecture.',
  },
  {
    student: 'kareem',
    courses: ['CSEN 911', 'CSEN 913', 'CSEN 914'],
    outcome: 'cancelled',
    note: 'Approved: graduating this year.',
    reason: 'The student decided not to take the extra electives.',
  },
  // Awaiting payment with too little in the wallet (EGP 1,500 for EGP 8,800) and a declined card attempt (REQ-091, 093).
  {
    student: 'kareem',
    courses: ['CSEN 502', 'CSEN 702'],
    outcome: 'awaiting',
    note: 'Approved: graduating this year, two courses above the allowance.',
  },
];

// Mandatory-course removal requests (REQ-064 to 069), through the real services: requested by the student's advisor
// while the schedule is a draft, then decided by the Coordinator (or left pending).
export const removalPlan = [
  {
    student: 'ahmed',
    course: 'CSEN 602',
    reason: 'restricted_course_pair',
    note: 'CSEN 602 would be taken together with CSEN 702 next Spring. Please defer it.',
    decision: 'rejected',
    decisionNote: 'Not a restricted pair: the course stays mandatory.',
  },
  {
    student: 'mostafa',
    course: 'COMM 401',
    reason: 'makeup_eligibility',
    note: 'He missed the final with an accepted excuse, so the first makeup applies.',
    decision: 'rejected',
    decisionNote: 'The makeup period for COMM 401 is over, so the course stays mandatory.',
  },
  {
    student: 'tarek',
    course: 'ENGD 301',
    reason: 'makeup_eligibility',
    note: 'He missed the final with an accepted excuse, so the first makeup applies.',
    decision: 'approved',
    decisionNote: 'Approved: the excuse was accepted, the first makeup applies.',
  },
  // a second pending one, so the Coordinator can approve one and reject the other (REQ-069)
  {
    student: 'farida',
    course: 'CSEN 403',
    reason: 'makeup_eligibility',
    note: 'She failed the regular sitting only, so the first makeup is still open.',
  },
  {
    student: 'khalid',
    course: 'CSEN 501',
    reason: 'makeup_eligibility',
    note: 'He failed the regular sitting only, so the first makeup is still open. The course should not be mandatory yet.',
  },
];

// Exit-exam requests (REQ-108, 109, 115): one in every status.
export const exitExamPlan = [
  {
    student: 'kareem',
    advisor: YOUSSEF,
    course: 'CSEN 602',
    reason:
      'CSEN 602 is offered in Spring only and clashes with every Spring 10 course he still needs, so it cannot be repeated before he graduates.',
    decision: 'approved',
    note: 'Approved. Register for the exit exam with the examinations office.',
  },
  {
    student: 'farida',
    advisor: SALMA,
    course: 'CSEN 403',
    reason: 'She would like to clear CSEN 403 without repeating it.',
    decision: 'rejected',
    note: 'Rejected: CSEN 403 is offered every Spring and fits her plan, so she must repeat it.',
  },
  {
    student: 'ahmed',
    advisor: HANA,
    course: 'CSEN 602',
    reason: 'CSEN 602 is his only failed course and Spring 8 is full with the bachelor project.',
  },
  // a second pending one, so the Coordinator can approve one and reject the other (REQ-109)
  {
    student: 'khalid',
    advisor: HANA,
    course: 'CSEN 501',
    reason:
      'CSEN 501 is his only failed course and he is on probation, so repeating it would cost him a full course load.',
  },
];

// Graduation plans (REQ-103 to 114). `terms` uses the plan's own term names: a season and the semester number.
//   accepted   submitted and accepted: the student sees it (REQ-114)
//   submitted  waiting for the Coordinator (REQ-110 to 113)
//   rejected   submitted and rejected: back with its advisor as a private draft, with the Coordinator's note
//   draft      a private draft that only its advisor sees (REQ-106)
export const graduationPlans = [
  {
    student: 'kareem',
    advisor: YOUSSEF,
    state: 'accepted',
    coveredByExitExam: true,
    terms: [
      {
        season: 'Spring',
        semester: 10,
        courseCodes: ['HUMA 1001', 'CSEN 1004', 'DMET 1001', 'DMET 1002', 'DMET 1003'],
      },
    ],
    note: 'Accepted: he finishes in Spring 10, with the exit exam for CSEN 602.',
  },
  {
    student: 'layla',
    advisor: OMAR,
    state: 'rejected',
    terms: [
      {
        season: 'Spring',
        semester: 10,
        courseCodes: ['HUMA 1001', 'CSEN 1001', 'CSEN 1002', 'CSEN 1003'],
      },
      { season: 'Winter', semester: 11, courseCodes: ['CSEN 1004'] },
    ],
    note: 'Rejected: the Seminar fits in Spring 10, so she does not need an extra Winter term.',
  },
  {
    student: 'layla',
    advisor: HANA,
    state: 'submitted',
    terms: [
      {
        season: 'Spring',
        semester: 10,
        courseCodes: ['HUMA 1001', 'CSEN 1004', 'CSEN 1001', 'CSEN 1002', 'CSEN 1003'],
      },
    ],
  },
  // a second submitted plan, so the Coordinator can accept one and reject the other (REQ-113)
  {
    student: 'layla',
    advisor: MONA,
    state: 'submitted',
    terms: [
      {
        season: 'Spring',
        semester: 10,
        courseCodes: ['HUMA 1001', 'CSEN 1004', 'CSEN 1001', 'CSEN 1002', 'CSEN 1003'],
      },
    ],
  },
  {
    student: 'layla',
    advisor: YOUSSEF,
    state: 'draft',
    terms: [{ season: 'Spring', semester: 10, courseCodes: ['CSEN 1001', 'CSEN 1002'] }],
  },
];

// ---------------------------------------------------------------------------------------------
// Cohorts with offerings in the evaluation term (all odd semesters, both majors) and their study groups.
// CS 7 has 21 groups: all but 3 have published templates with the same courses (the swap groups), 3 a draft
// template.
// ---------------------------------------------------------------------------------------------
export const cohorts = [
  { major: 'CS', semester: 1, groups: 2 },
  { major: 'DMET', semester: 1, groups: 2 },
  { major: 'CS', semester: 3, groups: 2 },
  { major: 'DMET', semester: 3, groups: 2 },
  { major: 'CS', semester: 5, groups: 2 },
  { major: 'DMET', semester: 5, groups: 2 },
  { major: 'CS', semester: 7, groups: SWAP_MARKET_GROUPS },
  { major: 'DMET', semester: 7, groups: 2 },
  { major: 'CS', semester: 9, groups: 1 },
  { major: 'DMET', semester: 9, groups: 1 },
];

const SEMESTER_9 = [
  { major: 'CS', semester: 9, groups: 1 },
  { major: 'DMET', semester: 9, groups: 1 },
];
// Offerings on top of the cohort courses.
//   electives: offered and published, or offered but unpublished (REQ-027). CSEN 915 is left for the Administrator to
//   create live (REQ-022) or to copy from last Winter (REQ-024). Spring electives get no offering in a Winter term.
//   Seminar and Project Management: the two humanities a bachelor student can take with the project in Winter
//   (REQ-060). `avoid` keeps them clear of the semester 9 timetable, so they can be scheduled with semester 9 courses.
export const extraOfferings = [
  { code: 'CSEN 911', isPublished: true },
  { code: 'CSEN 912', isPublished: true },
  { code: 'CSEN 913', isPublished: true },
  { code: 'CSEN 914', isPublished: true },
  { code: 'DMET 911', isPublished: true },
  { code: 'DMET 912', isPublished: false },
  {
    code: 'CSEN 1004',
    isPublished: true,
    avoid: SEMESTER_9,
    eligibleGroups: [
      { major: 'CS', semester: 10 },
      { major: 'DMET', semester: 10 },
    ],
  },
  {
    code: 'HUMA 1001',
    isPublished: true,
    avoid: SEMESTER_9,
    eligibleGroups: [
      { major: 'CS', semester: 10 },
      { major: 'DMET', semester: 10 },
    ],
  },
];
export const NOT_OFFERED_ELECTIVE = 'CSEN 915';

// Last Winter's offerings, the source for REQ-024. Copying them into the current term must:
//   skip   CSEN 701, CSEN 703 and CSEN 911 (the current term already offers them)
//   copy   CSEN 915 as an unpublished draft, and flag its room and instructor conflict (see workflow.js)
export const pastOfferingCodes = ['CSEN 701', 'CSEN 703', 'CSEN 911', NOT_OFFERED_ELECTIVE];

// Standard schedule templates (REQ-028/029). Anything not listed has no template, so the Coordinator can create one
// live (for example CS 5 group 1, then assign Hana Ashraf to it).
export const templates = [
  { major: 'CS', semester: 7, groupNumber: 1, publish: true },
  { major: 'CS', semester: 7, groupNumber: 2, publish: true },
  {
    major: 'CS',
    semester: 7,
    groupNumber: 3,
    publish: false,
    onlyCourses: ['CSEN 701', 'CSEN 703'],
  },
  { major: 'DMET', semester: 7, groupNumber: 1, publish: true },
  // CS 7 groups 4 to 21: the rest of the Smart Swap Marketplace groups (same courses as 1 and 2).
  ...Array.from({ length: SWAP_MARKET_GROUPS - 3 }, (_, i) => ({
    major: 'CS',
    semester: 7,
    groupNumber: i + 4,
    publish: true,
  })),
];

// The exact numbers of the workbook's Evaluation DB sheet, checked by the runner after seeding.
export const SHEET_COUNTS = {
  administrators: 1,
  coordinators: 1,
  advisors: 5,
  advisingStudents: 10,
  electives: 10,
};
