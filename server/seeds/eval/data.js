// Evaluation DB: every account, profile and workflow state the evaluation needs. Pure data, no database.
// Counts follow the workbook's Evaluation DB sheet exactly: 1 administrator, 1 coordinator, 5 advisors,
// 10 advising students (student ID, full name, GPA, faculty MET, major, standing, semester, active/inactive).
// The only normal student is Khalid's real GUC email, so the password-reset OTP can be shown live.
// Names, student IDs, grades and wallet amounts are invented evaluation data, not real students.
import { ROLES } from '../../src/config/constants.js';

export const EVAL_DB_HINT = 'eval'; // the runner refuses a database whose name does not contain this

// ---------------------------------------------------------------------------------------------
// The academic term being advised during the evaluation. Both deadlines must still be ahead on the
// evaluation day, otherwise drafts, preferences and swaps are (correctly) blocked.
// ---------------------------------------------------------------------------------------------
export const evalTerm = {
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-09-19T09:00:00+03:00'),
  teachingStart: new Date('2026-09-26T08:15:00+03:00'),
  swapDeadline: new Date('2026-11-15T23:59:00+02:00'),
  advisingDeadline: new Date('2026-11-30T23:59:00+02:00'),
  teachingEnd: new Date('2027-01-07T17:15:00+02:00'),
  termEnd: new Date('2027-01-28T17:00:00+02:00'),
};

// ---------------------------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------------------------
export const administrator = {
  email: 'admin@guc.edu.eg',
  fullName: 'Amira Mansour',
  role: ROLES.ADMINISTRATOR,
};
export const coordinator = {
  email: 'coordinator@guc.edu.eg',
  fullName: 'Karim Lotfy',
  role: ROLES.COORDINATOR,
};
export const advisors = [
  'Hana Adel',
  'Omar Fathy',
  'Salma Nabil',
  'Youssef Ramy',
  'Mona Sherif',
  'Hadwa Hassan',
].map((fullName, i) => ({
  email: fullName === 'Hadwa Hassan' ? 'hadwa.hassan@guc.edu.eg' : `advisor${i + 1}@guc.edu.eg`,
  fullName,
  role: ROLES.ADVISOR,
}));
export const staffAccounts = [administrator, coordinator, ...advisors];

// ---------------------------------------------------------------------------------------------
// Normal students: Khalid (CS 7, group 1) and Nour (CS 7, group 2), assigned by the seed. They can swap with each other.
// ---------------------------------------------------------------------------------------------
export const normalStudents = [
  {
    email: 'khalid.khedr@student.guc.edu.eg',
    fullName: 'Khalid Khedr',
    studentId: '58-10001',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 1,
  },
  // Second normal student for the swap demo (REQ-035 to 037): same major, semester and courses as Khalid, in group 2.
  {
    email: 'nour.hossam@student.guc.edu.eg',
    fullName: 'Nour Hossam',
    studentId: '58-10002',
    major: 'CS',
    currentSemester: 7,
    groupNumber: 2,
  },
];

// ---------------------------------------------------------------------------------------------
// The 10 advising students.
//   profile      grade pattern of passed courses (GPA and standing are calculated from the records)
//   events       what happened to one course's regular attempt:
//                failed | unattended | first_makeup | second_makeup | summer (failed in Spring, passed in Summer)
//   transfer     the advising reason "Transfer" (cannot be derived from grades)
//   workflow     not_started | draft | ready (Ready for Student Review) | processed, built through the real services
//   draft        { group, courses? }: the cohort group whose slots are used; `courses` = only these (partial draft)
//   previousAdvisor  index of an earlier advisor (closed assignment row = reassignment history, REQ-014)
// ---------------------------------------------------------------------------------------------
export const advisingStudents = [
  {
    fullName: 'Ahmed Hassan',
    studentId: '58-10231',
    major: 'CS',
    currentSemester: 7,
    active: true,
    advisor: 0,
    profile: 'average',
    events: { 'CSEN 602': 'failed', 'CSEN 604': 'summer', 'MNGT 601': 'first_makeup' },
    workflow: 'ready',
    draft: { group: 2 },
    // REQ-040 to 042: one request in every status. `pick` = the nth slot of that type in his schedule;
    // approved/rejected are decided by his advisor, and an approved one gets a replacement slot of another group.
    slotChanges: [
      { pick: ['lecture', 0], status: 'approved', hoursAgo: 30, note: 'Prefer group 1 on Sunday.', response: 'Approved. See the replacement slot.' },
      { pick: ['lecture', 1], status: 'rejected', hoursAgo: 20, note: 'Any morning group.', response: 'No free seats in the other groups.' },
      { pick: ['tutorial', 0], status: 'withdrawn', hoursAgo: 12, note: 'Found a better arrangement.' },
      { pick: ['lab', 0], status: 'pending', hoursAgo: 3, note: 'Group 1 or a Tuesday, please.' },
    ],
    preferences: {
      items: [
        { type: 'desiredDayOff', day: 'Thursday' },
        { type: 'avoidedTimeRange', startTime: '15:45', endTime: '17:15' },
        { type: 'preferredGroup', groupNumber: 2 },
      ],
      note: 'I work part time on Thursdays, so a free Thursday would help a lot.',
    },
    wallet: [
      [
        '2026-09-03T10:00:00+03:00',
        'credit',
        2400,
        'Refund for cancelled extra-hours request (3 new-course hours)',
      ],
      [
        '2026-09-15T12:30:00+03:00',
        'debit',
        1600,
        'Payment for extra-hours request (2 new-course hours)',
      ],
      [
        '2026-10-01T09:00:00+03:00',
        'credit',
        1000,
        'Refund for cancelled extra-hours request (1 repeated-course hour)',
      ],
    ],
  },
  {
    fullName: 'Nour Ibrahim',
    studentId: '58-10457',
    major: 'DMET',
    currentSemester: 7,
    active: true,
    advisor: 0,
    profile: 'weak',
    events: { 'DMET 603': 'failed', 'DMET 601': 'second_makeup' },
    workflow: 'draft',
    draft: { group: 1, courses: ['CSEN 701', 'DMET 704'] },
    preferences: {
      items: [
        { type: 'preferredDay', day: 'Sunday' },
        { type: 'preferredDay', day: 'Monday' },
        { type: 'avoidedDay', day: 'Saturday' },
      ],
      note: '',
    },
  },
  {
    fullName: 'Mariam Khaled',
    studentId: '61-11872',
    major: 'CS',
    currentSemester: 5,
    active: true,
    advisor: 1,
    profile: 'strong',
    events: {},
    transfer: true,
    workflow: 'processed',
    draft: { group: 1 },
    wallet: [
      [
        '2026-09-25T08:45:00+03:00',
        'credit',
        800,
        'Refund for cancelled extra-hours request (1 new-course hour)',
      ],
    ],
  },
  {
    fullName: 'Mostafa Adel',
    studentId: '61-12094',
    major: 'DMET',
    currentSemester: 5,
    active: true,
    advisor: 1,
    previousAdvisor: 2,
    profile: 'average',
    transfer: true,
    events: { 'ELCT 401': 'second_makeup' },
    workflow: 'not_started',
    preferences: {
      items: [
        { type: 'preferredTimeRange', startTime: '08:15', endTime: '13:15' },
        { type: 'preferredGroup', groupNumber: 1, courseCode: 'DMET 502', slotType: 'lab' },
      ],
      note: 'Transferred last year; I prefer morning slots.',
    },
    wallet: [
      [
        '2026-09-05T11:00:00+03:00',
        'credit',
        2000,
        'Refund for cancelled extra-hours request (2 repeated-course hours)',
      ],
      [
        '2026-09-20T14:00:00+03:00',
        'debit',
        2000,
        'Payment for extra-hours request (2 repeated-course hours)',
      ],
    ],
  },
  {
    fullName: 'Farida Samir',
    studentId: '64-13310',
    major: 'CS',
    currentSemester: 3,
    active: true,
    advisor: 2,
    profile: 'weak',
    events: { 'MATH 203': 'failed', 'PHYS 202': 'summer' },
    workflow: 'draft',
    draft: { group: 2, courses: ['MATH 301', 'CSEN 301'] },
  },
  {
    fullName: 'Tarek Wael',
    studentId: '64-13562',
    major: 'DMET',
    currentSemester: 3,
    active: true,
    // REQ-118: on probation last semester, in good standing now, so recording the standings resets his counter.
    probationLastSemester: true,
    advisor: 2,
    profile: 'average',
    events: { 'ENGD 301': 'unattended', 'CSEN 202': 'first_makeup' },
    workflow: 'ready',
    draft: { group: 1 },
    // Three requests for the staff list (REQ-043): Tarek's advisor (the third) sees these, Ahmed's advisor (the first)
    // sees his four, the other advisors see an empty list, and the coordinator sees all seven.
    slotChanges: [
      { pick: ['lecture', 0], status: 'pending', hoursAgo: 2, note: '' },
      { pick: ['tutorial', 0], status: 'rejected', hoursAgo: 26, note: 'A Monday group, please.', response: 'The Monday groups are full.' },
      { pick: ['lab', 0], status: 'pending', hoursAgo: 8, note: 'Any group after 12:00.' },
    ],
    preferences: {
      items: [{ type: 'avoidedTimeRange', day: 'Wednesday', startTime: '13:45', endTime: '17:15' }],
      note: 'Training on Wednesday afternoons.',
    },
  },
  {
    fullName: 'Layla Magdy',
    studentId: '55-09841',
    major: 'CS',
    currentSemester: 9,
    active: true,
    advisor: 3,
    profile: 'strong',
    transfer: true,
    events: {},
    workflow: 'not_started',
    wallet: [
      [
        '2026-09-28T13:15:00+03:00',
        'credit',
        1600,
        'Refund for cancelled extra-hours request (2 new-course hours)',
      ],
    ],
  },
  {
    fullName: 'Kareem Tamer',
    studentId: '55-09977',
    major: 'DMET',
    currentSemester: 9,
    active: false,
    advisor: 3,
    profile: 'average',
    events: { 'DMET 702': 'failed', 'DMET 703': 'failed', 'DMET 704': 'first_makeup' },
    workflow: 'not_started',
  },
  {
    fullName: 'Jana Osama',
    studentId: '67-14408',
    major: 'CS',
    currentSemester: 2,
    active: true,
    advisor: 4,
    profile: 'strong',
    transfer: true,
    events: {},
    workflow: 'not_started',
  },
  {
    fullName: 'Ziad Emad',
    studentId: '64-13695',
    major: 'DMET',
    currentSemester: 4,
    active: false,
    advisor: 4,
    profile: 'weak',
    events: { 'MATH 301': 'failed', 'ELCT 301': 'failed' },
    workflow: 'not_started',
  },
].map((s) => ({
  ...s,
  email: `${s.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
  role: ROLES.ADVISING_STUDENT,
}));

// ---------------------------------------------------------------------------------------------
// Mandatory-course removal requests (REQ-064 to 069), one in every state, from two advisors on different days.
// Every course is a failed or unattended course of that student (a REQ-061 mandatory candidate). The odd semesters
// are offered in this Winter term and every candidate here is from an even semester, so the course is never part of
// a draft's picked slots; it is chosen as one of the draft's mandatory courses instead (REQ-063).
//   pending   built through the real services on a draft: the course is chosen as mandatory (saveMandatoryCourses),
//             then the advisor requests its removal (createRemovalRequest), so the student is Pending Approval.
//             Approving Nour's shows the course leave her draft's mandatory courses; Farida's is the one to reject.
//   approved / rejected  decided earlier, stored directly (the schedule is Ready for Student Review now, and a
//             request can only be made on a draft).
// ---------------------------------------------------------------------------------------------
export const mandatoryRemovals = [
  {
    student: 'Nour Ibrahim',
    course: 'DMET 603',
    reason: 'makeup_eligibility',
    note: 'She failed the regular sitting only, so the first makeup is still open. The course should not be mandatory yet.',
    daysAgo: 1,
  },
  {
    student: 'Farida Samir',
    course: 'MATH 203',
    reason: 'restricted_course_pair',
    note: 'MATH 203 and MATH 301 would be in the same term. Please defer MATH 203 to Spring.',
    daysAgo: 2,
  },
  {
    student: 'Ahmed Hassan',
    course: 'CSEN 602',
    reason: 'makeup_eligibility',
    note: 'He can still sit the first makeup of Operating Systems.',
    daysAgo: 9,
    decision: { status: 'rejected', note: 'The makeup period for CSEN 602 is over, so the course stays mandatory.', daysAgo: 8 },
  },
  {
    student: 'Tarek Wael',
    course: 'ENGD 301',
    reason: 'makeup_eligibility',
    note: 'He missed the final with an accepted excuse, so the first makeup applies.',
    daysAgo: 6,
    decision: { status: 'approved', note: 'Approved: the excuse was accepted, the first makeup applies.', daysAgo: 5 },
  },
];

// ---------------------------------------------------------------------------------------------
// Cohorts with offerings in the evaluation term (all odd semesters, both majors) and their study groups.
// CS 7 has three groups: 1 and 2 published (Khalid is in 1, 2 is his swap destination), 3 a draft.
// ---------------------------------------------------------------------------------------------
export const cohorts = [
  { major: 'CS', semester: 1, groups: 2 },
  { major: 'DMET', semester: 1, groups: 2 },
  { major: 'CS', semester: 3, groups: 2 },
  { major: 'DMET', semester: 3, groups: 2 },
  { major: 'CS', semester: 5, groups: 2 },
  { major: 'DMET', semester: 5, groups: 2 },
  { major: 'CS', semester: 7, groups: 3 },
  { major: 'DMET', semester: 7, groups: 2 },
  { major: 'CS', semester: 9, groups: 1 },
  { major: 'DMET', semester: 9, groups: 1 },
];

// Winter electives: offered and published, offered but unpublished (REQ-027), or left for the
// Administrator to create live (REQ-022). Spring electives get no offering in a Winter term.
export const electiveOfferings = {
  published: ['CSEN 911', 'CSEN 912', 'CSEN 913', 'CSEN 914', 'DMET 911'],
  unpublished: ['DMET 912'],
  notOffered: ['CSEN 915'],
};

// Standard schedule templates (REQ-028/029). Anything not listed has no template, so a Coordinator can
// create one live (for example CS 5 group 1).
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
];

// The exact numbers of the workbook's Evaluation DB sheet, checked by the runner after seeding.
export const SHEET_COUNTS = {
  administrators: 1,
  coordinators: 1,
  advisors: 6,
  advisingStudents: 10,
  electives: 10,
};
