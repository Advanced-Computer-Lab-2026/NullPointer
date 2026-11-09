import { vi } from 'vitest';
import User from '../../src/models/User.js';
import Student from '../../src/models/Student.js';
import Course from '../../src/models/Course.js';
import Offering from '../../src/models/Offering.js';
import AcademicRecord from '../../src/models/AcademicRecord.js';
import AdvisingSchedule from '../../src/models/AdvisingSchedule.js';
import ExtraHoursRequest from '../../src/models/ExtraHoursRequest.js';
import { findTermById, findOpenAdvisingTerm } from '../../src/services/termLookup.js';
import { signToken } from '../../src/utils/jwt.js';

// Shared fake data for the extra-hours tests (REQ-083 to 087, 095, 096, 120). Each test file mocks the models with
// vi.mock (hoisted, so it cannot live here) and calls world() to describe the student, draft and requests.
// Every query is answered by what world() was given, so a test only states what matters to it.

export const IDS = {
  advisor: '64b000000000000000000011',
  otherAdvisor: '64b000000000000000000012',
  coordinator: '64b000000000000000000013',
  studentUser: '64b0000000000000000000f1',
  student: '64b0000000000000000000b1',
  otherStudent: '64b0000000000000000000b2',
  term: '64b0000000000000000000a1',
  schedule: '64b0000000000000000000c1',
  request: '64b0000000000000000000d1',
  newCourse: '64b0000000000000000000e1', // CSEN 601, 3 hours
  repeatCourse: '64b0000000000000000000e2', // MATH 301, 2 hours, failed before
  draftCourse: '64b0000000000000000000e9', // in the draft
};

export const term = { _id: IDS.term, season: 'Winter', academicYear: '2026/2027' };

export const COURSES = {
  [IDS.newCourse]: { _id: IDS.newCourse, code: 'CSEN 601', name: 'Computer Architecture', creditHours: 3 },
  [IDS.repeatCourse]: { _id: IDS.repeatCourse, code: 'MATH 301', name: 'Numerical Analysis', creditHours: 2 },
};

// A query chain: populate/sort/select/skip/limit return the chain, lean() resolves the value.
export const chain = (value) => {
  const c = {};
  for (const method of ['populate', 'sort', 'select', 'skip', 'limit', 'session']) c[method] = vi.fn(() => c);
  c.lean = vi.fn(async () => (typeof value === 'function' ? value() : value));
  return c;
};

export const tokenFor = (role, _id, fullName = 'Hana Adel') => {
  const user = { _id, role, isActive: true, fullName };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
export const asAdvisor = () => tokenFor('advisor', IDS.advisor, 'Hana Adel');
export const asCoordinator = () => tokenFor('coordinator', IDS.coordinator, 'Karim Coordinator');
export const asStudent = () => tokenFor('advising_student', IDS.studentUser, 'Ahmed Hassan');

// student: Student fields; draftHours: hours already in the advising draft; others: the student's other active
// requests as [{ courseId, hours }]; records: AcademicRecord rows; offered: course ids published in the term.
export function world({
  student = {},
  draftHours = 0,
  others = [],
  records = [],
  offered = [IDS.newCourse, IDS.repeatCourse],
  requests = [],
} = {}) {
  const profile = {
    _id: IDS.student,
    studentId: '64-10001',
    major: 'CS',
    currentSemester: 5, // allowance 30
    gpa: 2.4,
    academicStanding: 'Good Academic Standing',
    advisor: IDS.advisor,
    user: { _id: IDS.studentUser, fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
    ...student,
  };

  findOpenAdvisingTerm.mockResolvedValue(term);
  findTermById.mockResolvedValue(term);

  Student.findOne.mockImplementation((filter = {}) => {
    if (filter.studentId) return chain(filter.studentId === profile.studentId ? profile : null);
    if (filter.user) return chain(String(filter.user) === IDS.studentUser ? { _id: IDS.student } : null);
    return chain({ ...profile, user: profile.user._id }); // by _id (decision, withdraw)
  });
  Student.find.mockImplementation((filter = {}) => {
    if (filter.advisor) return chain(String(filter.advisor) === IDS.advisor ? [{ _id: IDS.student }] : []);
    if (filter.studentId instanceof RegExp) {
      return chain([profile].filter((p) => filter.studentId.test(p.studentId)).map((p) => ({ _id: p._id })));
    }
    return chain([]);
  });
  Student.updateOne.mockResolvedValue({ acknowledged: true });

  AdvisingSchedule.findOne.mockReturnValue(
    chain(draftHours ? { _id: IDS.schedule, entries: [{ offering: 'o-draft' }] } : null),
  );
  Offering.find.mockImplementation((filter = {}) => {
    if (filter._id) return chain([{ _id: 'o-draft', course: IDS.draftCourse }]); // the draft's offerings
    const wanted = filter.course?.$in;
    const list = offered
      .filter((id) => !wanted || wanted.includes(id))
      .map((id) => ({ _id: `o-${id}`, course: id }));
    return chain(list);
  });
  Course.find.mockImplementation((filter = {}, projection) => {
    if (projection === 'creditHours') return chain([{ _id: IDS.draftCourse, creditHours: draftHours }]);
    const ids = (filter._id?.$in ?? []).map(String);
    return chain(ids.map((id) => COURSES[id]).filter(Boolean));
  });
  AcademicRecord.find.mockReturnValue(chain(records));

  ExtraHoursRequest.find.mockImplementation((filter = {}) => {
    if (filter.student && filter.term) {
      // the student's other active requests (hoursPicture)
      return chain(others.map((o, i) => ({ _id: `other-${i}`, courses: [{ course: o.courseId, hours: o.hours }] })));
    }
    return chain(requests);
  });
  ExtraHoursRequest.countDocuments.mockResolvedValue(requests.length);
  ExtraHoursRequest.create.mockImplementation(async ([doc]) => [{ _id: IDS.request, ...doc }]);

  return profile;
}

// A stored request, populated the way the list and detail endpoints read it.
export const storedRequest = (overrides = {}) => ({
  _id: IDS.request,
  student: {
    _id: IDS.student,
    studentId: '64-10001',
    major: 'CS',
    advisor: IDS.advisor,
    user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
  },
  term,
  requestedBy: { _id: IDS.advisor, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg', role: 'advisor' },
  courses: [
    { course: IDS.newCourse, courseCode: 'CSEN 601', hours: 3, isRepeat: false, rate: 800, subtotal: 2400 },
  ],
  totalHours: 3,
  totalCost: 2400,
  eligibility: { passed: true },
  status: 'pending',
  history: [{ status: 'pending', by: { fullName: 'Hana Adel', role: 'advisor' }, at: new Date('2026-11-01T10:00:00Z') }],
  createdAt: new Date('2026-11-01T10:00:00Z'),
  ...overrides,
});
