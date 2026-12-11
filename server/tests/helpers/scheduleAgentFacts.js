// Test helper for the schedule agent: a small, realistic set of facts (what facts.js loads), built in memory.
// Courses: CSEN 301 (mandatory, failed), CSEN 401 (needs CSEN 301), CSEN 501, CSEN 601, HUMA 101, HUMA 201,
// CSEN 701 (needs CSEN 601), CSEN 799 (Winter only). All Spring offerings have one lecture + one tutorial per group.

const TERM_ID = '64b0000000000000000000a1';
let nextId = 1;
const oid = () => `64b00000000000000000${String(nextId++).padStart(4, '0')}`;

const slot = (type, groupNumber, day, startTime, endTime, extra = {}) => ({
  _id: oid(),
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room: `${type === 'lecture' ? 'H' : 'C'}${groupNumber}`,
  maxCapacity: extra.maxCapacity ?? 30,
  assignedCount: extra.assignedCount ?? 0,
});

const COURSE_ROWS = [
  // code, creditHours, lecture, tutorial, lab, type, prerequisites, seasons, semester
  ['CSEN 301', 4, 2, 2, 0, 'core', [], ['Winter', 'Spring'], 3],
  ['CSEN 401', 4, 2, 2, 0, 'core', ['CSEN 301'], ['Winter', 'Spring'], 4],
  ['CSEN 501', 4, 2, 2, 0, 'core', [], ['Winter', 'Spring'], 5],
  ['CSEN 601', 4, 2, 2, 0, 'core', [], ['Winter', 'Spring'], 6],
  ['HUMA 101', 2, 2, 0, 0, 'huma', [], ['Winter', 'Spring'], 1],
  ['HUMA 201', 2, 2, 0, 0, 'huma', [], ['Spring'], 2],
  ['CSEN 701', 4, 2, 2, 0, 'core', ['CSEN 601'], ['Winter', 'Spring'], 7],
  ['CSEN 799', 4, 2, 2, 0, 'elective', [], ['Winter'], 7],
];

// Slots per course in the Spring term (two groups each, at different times so a full schedule is possible).
const SLOT_PLAN = {
  'CSEN 301': [
    ['lecture', 1, 'Sunday', '08:30', '10:30'],
    ['tutorial', 1, 'Sunday', '10:45', '12:45'],
    ['lecture', 2, 'Thursday', '08:30', '10:30'],
    ['tutorial', 2, 'Thursday', '10:45', '12:45'],
  ],
  'CSEN 501': [
    ['lecture', 1, 'Monday', '08:30', '10:30'],
    ['tutorial', 1, 'Monday', '10:45', '12:45'],
    ['lecture', 2, 'Sunday', '08:30', '10:30'],
    ['tutorial', 2, 'Sunday', '10:45', '12:45'],
  ],
  'CSEN 601': [
    ['lecture', 1, 'Tuesday', '08:30', '10:30'],
    ['tutorial', 1, 'Tuesday', '10:45', '12:45'],
    ['lecture', 2, 'Wednesday', '08:30', '10:30'],
    ['tutorial', 2, 'Wednesday', '10:45', '12:45'],
  ],
  'HUMA 101': [['lecture', 1, 'Saturday', '08:30', '10:30']],
  'HUMA 201': [['lecture', 1, 'Saturday', '10:45', '12:45']],
  'CSEN 701': [
    ['lecture', 1, 'Saturday', '13:00', '15:00'],
    ['tutorial', 1, 'Saturday', '15:15', '17:15'],
  ],
};

/**
 * Facts for an advising student in semester 5 (allowance 30), Spring term, with CSEN 301 failed (mandatory).
 * Options: allowance, onProbation, graduatingWithinYear, mandatory (codes), removed (codes), passed (codes),
 * extraHours (views), preferences (items), schedule (facts.schedule), bachelor, slotOverrides { code: [rows] }.
 */
export function makeFacts(options = {}) {
  nextId = 1;
  const courses = COURSE_ROWS.map(
    ([
      code,
      creditHours,
      lectureHours,
      tutorialHours,
      labHours,
      type,
      prerequisites,
      offeringSeasons,
      semester,
    ]) => ({
      _id: oid(),
      code,
      name: `${code} name`,
      creditHours,
      lectureHours,
      tutorialHours,
      labHours,
      type,
      majors: ['CSEN', 'DMET'],
      prerequisites,
      offeringSeasons,
      recommendedSemesters: [{ major: 'CSEN', semester }],
    }),
  );
  const byCode = new Map(courses.map((c) => [c.code.toLowerCase(), c]));
  const plan = { ...SLOT_PLAN, ...(options.slotOverrides ?? {}) };
  const offerings = Object.entries(plan).map(([code, rows]) => ({
    _id: oid(),
    course: byCode.get(code.toLowerCase())._id,
    term: TERM_ID,
    isPublished: true,
    slots: rows.map((r) => slot(...r)),
  }));
  const coursesById = new Map(courses.map((c) => [String(c._id), c]));
  const offeringsById = new Map(offerings.map((o) => [String(o._id), o]));
  const offeringsByCode = new Map(
    offerings.map((o) => {
      const course = coursesById.get(String(o.course));
      return [
        course.code.toLowerCase(),
        {
          offeringId: String(o._id),
          code: course.code,
          slots: o.slots.map((s) => ({
            id: String(s._id),
            type: s.type,
            groupNumber: s.groupNumber,
            day: s.day,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room,
            maxCapacity: s.maxCapacity,
            remaining: s.maxCapacity - s.assignedCount,
          })),
        },
      ];
    }),
  );

  const passed = new Set((options.passed ?? ['CSEN 201']).map((c) => c.toLowerCase()));
  const mandatoryCodes = options.mandatory ?? ['CSEN 301'];
  const candidate = (code) => ({
    courseCode: code,
    courseName: `${code} name`,
    creditHours: byCode.get(code.toLowerCase())?.creditHours ?? 4,
    reason: 'failed',
    removalRequest: null,
  });
  // eligible = offered this season, prerequisites passed, not passed (like computeEligibleCourses)
  const eligible = courses
    .filter((c) => offeringsByCode.has(c.code.toLowerCase()))
    .filter((c) => c.offeringSeasons.includes('Spring'))
    .filter((c) => !passed.has(c.code.toLowerCase()))
    .filter((c) => c.prerequisites.every((p) => passed.has(p.toLowerCase())))
    .map((c) => ({
      code: c.code,
      name: c.name,
      type: c.type,
      creditHours: c.creditHours,
      offeringSeasons: c.offeringSeasons,
      recommendedSemester: c.recommendedSemesters[0].semester,
      prerequisites: c.prerequisites,
    }));
  // like facts.js: in the bachelor term only the project's courses are eligible
  const bachelorCodes = new Set((options.bachelor?.allowedCodes ?? []).map((c) => c.toLowerCase()));
  const eligibleList = options.bachelor
    ? eligible.filter((c) => bachelorCodes.has(c.code.toLowerCase()))
    : eligible;
  const unlocks = new Map();
  for (const c of courses)
    for (const p of c.prerequisites)
      unlocks.set(p.toLowerCase(), (unlocks.get(p.toLowerCase()) ?? 0) + 1);

  const allowance = options.allowance === undefined ? 30 : options.allowance;
  const approvedExtra = (options.extraHours ?? [])
    .filter((r) => r.counts)
    .reduce((s, r) => s + r.totalHours, 0);
  const student = {
    _id: '64b0000000000000000000b1',
    studentId: '64-10001',
    major: 'CS',
    currentSemester: 5,
  };
  const term = {
    _id: TERM_ID,
    academicYear: '2026/2027',
    season: 'Spring',
    advisingDeadline: new Date(Date.now() + 864e5),
  };

  return {
    viewer: { id: '64b000000000000000000011', role: 'advisor' },
    student: {
      id: student._id,
      studentId: '64-10001',
      fullName: 'Test Student',
      major: 'CS',
      currentSemester: 5,
      gpa: 2.5,
      onProbation: options.onProbation ?? false,
      graduatingWithinYear: options.graduatingWithinYear ?? false,
      advisingReasons: ['failed courses'],
    },
    term: {
      id: TERM_ID,
      label: 'Spring 2026/2027',
      season: 'Spring',
      academicYear: '2026/2027',
      advisingDeadline: term.advisingDeadline,
      isOpen: true,
    },
    hours: {
      allowance,
      standard: allowance,
      approvedExtra,
      maximum: 34,
      extraLimit: options.graduatingWithinYear ? null : 3,
    },
    schedule: options.schedule ?? null,
    canCreateDraft: !options.schedule,
    preferences: options.preferences
      ? { items: options.preferences, note: options.note ?? '', updatedAt: new Date() }
      : null,
    history: { passed, current: new Set() },
    mandatory: {
      candidates: mandatoryCodes.map(candidate),
      removed: (options.removed ?? []).map(candidate),
    },
    extraHours: options.extraHours ?? [],
    bachelor: options.bachelor ?? null,
    catalogue: byCode,
    unlocks,
    offeringsByCode,
    eligible: eligibleList,
    raw: {
      student,
      term,
      schedule: null,
      records: [],
      offeringsById,
      coursesById,
      bachelor: options.bachelor ?? null,
    },
  };
}

// An approved extra-hours request view (facts.extraHours item) for the given course codes.
export const approvedExtraHours = (codes, { paymentPending = false, hours = 4 } = {}) => ({
  id: 'r1',
  status: 'approved',
  settlementStatus: paymentPending ? 'awaiting_payment_choice' : 'paid',
  totalHours: hours,
  courses: codes.map((code) => ({ code, hours, isRepeat: false })),
  createdAt: new Date('2026-11-20T10:00:00Z'),
  counts: true,
  paymentPending,
});
