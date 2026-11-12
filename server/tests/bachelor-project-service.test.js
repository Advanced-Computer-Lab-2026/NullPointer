import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import BachelorProject from '../src/models/BachelorProject.js';
import { requestExtraHours } from '../src/services/extraHours.service.js';
import { createBachelorProject, ENGLISH_COURSE_CODES } from '../src/services/bachelorProject.service.js';
import { ROLES } from '../src/config/constants.js';

// The models and Eslam's extra-hours service are mocked; the bachelor project service is the real one.
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/BachelorProject.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), deleteOne: vi.fn() },
}));
vi.mock('../src/services/extraHours.service.js', () => ({
  requestExtraHours: vi.fn(),
  getRequestOptions: vi.fn(),
}));

// A query that can be chained like a Mongoose one and ends with the given data
const query = (data) => {
  const q = {
    select: () => q,
    sort: () => q,
    populate: () => q,
    collation: () => q,
    lean: () => Promise.resolve(data),
  };
  return q;
};

const VIEWER = { _id: 'u1', fullName: 'Hana Adel' };
const STUDENT = {
  _id: 's1',
  studentId: '64-10001',
  major: 'CS',
  user: { fullName: 'Ahmed Hassan', role: ROLES.ADVISING_STUDENT },
};
const BODY = { studentId: '64-10001', season: 'Winter', courseIds: [] };
const TERM = { _id: 't1', season: 'Winter', academicYear: '2026/2027' };
const PASSED_ENGLISH = ENGLISH_COURSE_CODES.map((courseCode) => ({ courseCode, status: 'passed' }));

let pickedCourses;

beforeEach(() => {
  vi.clearAllMocks();
  pickedCourses = [];
  Student.findOne.mockReturnValue(query(STUDENT));
  AcademicRecord.find.mockReturnValue(query(PASSED_ENGLISH)); // eligible by default: every English course passed
  Course.find.mockImplementation((filter) => query(filter?._id ? pickedCourses : []));
  Course.findOne.mockReturnValue(query({ creditHours: 20 }));
  Term.findOne.mockReturnValue(query(TERM));
  BachelorProject.findOne.mockReturnValue(query(null));
  BachelorProject.create.mockResolvedValue({
    toObject: () => ({ _id: 'p1', season: 'Winter', courses: [] }),
  });
});

describe('createBachelorProject (REQ-060)', () => {
  it('refuses a student who is not eligible and gives the reasons', async () => {
    AcademicRecord.find.mockReturnValue(query([]));
    const err = await createBachelorProject(VIEWER, BODY).catch((e) => e);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('This student is not eligible for the bachelor project');
    expect(err.details[0].message).toMatch(/English courses not passed/);
    expect(BachelorProject.create).not.toHaveBeenCalled();
  });

  it('refuses a second project while the first one stands (409)', async () => {
    BachelorProject.findOne.mockReturnValue(query({ _id: 'p0' })); // no extra-hours request: it stands
    await expect(createBachelorProject(VIEWER, BODY)).rejects.toMatchObject({ statusCode: 409 });
    expect(BachelorProject.create).not.toHaveBeenCalled();
  });

  it.each(['withdrawn', 'rejected'])(
    'releases a project whose request was %s and creates a new one',
    async (status) => {
      BachelorProject.findOne.mockReturnValue(query({ _id: 'p0', extraHoursRequest: 'r1' }));
      ExtraHoursRequest.findById.mockReturnValue(query({ status }));
      const result = await createBachelorProject(VIEWER, BODY);
      expect(BachelorProject.deleteOne).toHaveBeenCalledWith({ _id: 'p0' });
      expect(BachelorProject.create).toHaveBeenCalledTimes(1);
      expect(result.id).toBe('p1');
    },
  );

  it('refuses extra courses when the season has no term', async () => {
    Term.findOne.mockReturnValue(query(null));
    await expect(
      createBachelorProject(VIEWER, { ...BODY, season: 'Spring', courseIds: ['c1'] }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(requestExtraHours).not.toHaveBeenCalled();
    expect(BachelorProject.create).not.toHaveBeenCalled();
  });

  it('still adds the project without courses when the season has no term', async () => {
    Term.findOne.mockReturnValue(query(null));
    const result = await createBachelorProject(VIEWER, { ...BODY, season: 'Spring' });
    expect(result.id).toBe('p1');
    expect(BachelorProject.create).toHaveBeenCalledWith(expect.objectContaining({ term: undefined }));
  });

  it('refuses Summer', async () => {
    await expect(createBachelorProject(VIEWER, { ...BODY, season: 'Summer' })).rejects.toMatchObject({
      statusCode: 400,
      message: 'Choose Winter or Spring',
    });
  });

  it('requests the courses in bachelor-project mode with the project hours from the catalogue', async () => {
    pickedCourses = [{ _id: 'c1', code: 'CSEN 701', name: 'Software Engineering', type: 'core' }];
    requestExtraHours.mockResolvedValue({ id: 'r1' });
    await createBachelorProject(VIEWER, { ...BODY, courseIds: ['c1'] });
    expect(requestExtraHours).toHaveBeenCalledWith(
      VIEWER,
      '64-10001',
      { termId: 't1', courseIds: ['c1'] },
      { bachelorProject: true, projectHours: 20 },
    );
    expect(BachelorProject.create).toHaveBeenCalledWith(expect.objectContaining({ extraHoursRequest: 'r1' }));
  });

  it('stops when the project course is missing from the catalogue', async () => {
    pickedCourses = [{ _id: 'c1', code: 'CSEN 701', name: 'Software Engineering', type: 'core' }];
    Course.findOne.mockReturnValue(query(null));
    await expect(createBachelorProject(VIEWER, { ...BODY, courseIds: ['c1'] })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(requestExtraHours).not.toHaveBeenCalled();
  });
});