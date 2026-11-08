import mongoose from 'mongoose';

export const termId = '64b000000000000000000016';
export const offeringId = '64b000000000000000000022';
export const admin = {
  _id: '64b000000000000000000001',
  role: 'administrator',
  isActive: true,
};

// Supplies approved timezone-qualified dates without imposing chronology rules.
export function termPayload(overrides = {}) {
  return {
    academicYear: '2026/2027',
    season: 'Winter',
    termStart: '2026-09-01T00:00:00+03:00',
    termEnd: '2027-01-31T23:59:59+02:00',
    teachingStart: '2026-09-15T00:00:00+03:00',
    teachingEnd: '2027-01-15T23:59:59+02:00',
    advisingDeadline: '2026-09-10T23:59:59+03:00',
    swapDeadline: '2026-09-20T23:59:59+03:00',
    ...overrides,
  };
}

// Builds a timetable group usable for lectures, tutorials, or labs.
export function slotPayload(type = 'lecture', overrides = {}) {
  return {
    type,
    groupNumber: 1,
    day: 'Saturday',
    startTime: '09:00',
    endTime: '10:30',
    room: 'C1.101',
    maxCapacity: 80,
    ...overrides,
  };
}

export const courseId = '64b000000000000000000018';

// Supplies complete synthetic catalogue metadata without inventing curriculum rules.
export function coursePayload() {
  return {
    code: 'CHEMp 102',
    name: 'QA fixture course',
    creditHours: 3,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    type: 'core',
    majors: ['CSEN', 'DMET'],
    recommendedSemesters: [{ major: 'CSEN', semester: 3 }],
    offeringSeasons: ['Winter'],
    prerequisites: [],
  };
}

// Supplies an existing catalogue reference and eligible groups.
export function offeringPayload(overrides = {}) {
  return {
    course: courseId,
    term: termId,
    instructors: ['QA instructor'],
    eligibleGroups: [{ major: 'CS', semester: 3 }],
    isPublished: false,
    slots: [slotPayload()],
    ...overrides,
  };
}

// Creates a genuine document for validation and serialization without persistence.
export async function validatedDocument(Model, data) {
  const document = new Model({
    ...data,
    createdAt: new Date('2026-10-03T09:00:00Z'),
    updatedAt: new Date('2026-10-03T09:00:00Z'),
  });
  await document.validate();
  return document;
}

// Constructs hydrated populated read data while retaining embedded capacity virtuals.
export function populatedOffering(Offering, Course, Term, overrides = {}) {
  const document = new Offering({
    ...offeringPayload(),
    course: new mongoose.Types.ObjectId(),
    _id: offeringId,
    ...overrides,
  });
  document.course = new Course({ _id: document.course, ...coursePayload() });
  document.term = new Term({ _id: termId, ...termPayload() });
  return document;
}
