import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { buildMandatoryCandidates } from '../src/services/academicHistory.service.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));

const id = (n) => n.toString(16).padStart(24, '0');

const student = {
  _id: id(10),
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 5,
  gpa: 1.9,
  completedHours: 12,
  user: { fullName: 'Mariam Khaled', email: 'mariam@student.guc.edu.eg', role: 'advising_student' },
  advisor: { fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
};

const rec = (courseCode, academicYear, season, status, sitting = 'regular', grade) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours: 6,
  academicYear,
  season,
  sitting,
  status,
  grade,
});

const records = [
  rec('CSEN 102', '2024/2025', 'Winter', 'passed', 'regular', 'B'),
  // failed, then passed in the first makeup: completed, NOT a candidate
  rec('MATH 103', '2024/2025', 'Winter', 'failed', 'regular', 'F'),
  rec('MATH 103', '2024/2025', 'Winter', 'passed', 'first_makeup', 'D'),
  // failed and never repeated: candidate
  rec('MATH 203', '2024/2025', 'Spring', 'failed', 'regular', 'F'),
  // registered but never attended: candidate
  rec('PHYSp 301', '2025/2026', 'Winter', 'unattended'),
  rec('CSEN 501', '2026/2027', 'Winter', 'current'),
];

describe('buildMandatoryCandidates (REQ-061)', () => {
  it('lists failed and unattended courses only, oldest first, with the reason', () => {
    const { courses } = buildMandatoryCandidates(student, records);
    expect(courses.map((c) => `${c.courseCode}:${c.reason}`)).toEqual([
      'MATH 203:failed',
      'PHYSp 301:unattended',
    ]);
    expect(courses[0]).toMatchObject({
      courseName: 'MATH 203 name',
      creditHours: 6,
      academicYear: '2024/2025',
      season: 'Spring',
      sitting: 'regular',
      grade: 'F',
    });
    expect(courses[1].grade).toBeNull();
  });

  it('does not list a course that was failed and then passed in a makeup', () => {
    const { courses } = buildMandatoryCandidates(student, records);
    expect(courses.map((c) => c.courseCode)).not.toContain('MATH 103');
  });

  it('keeps a course whose latest attempt (second makeup) failed again', () => {
    const { courses } = buildMandatoryCandidates(student, [
      rec('ELCT 401', '2025/2026', 'Winter', 'failed', 'regular', 'F'),
      rec('ELCT 401', '2025/2026', 'Winter', 'failed', 'first_makeup', 'F'),
      rec('ELCT 401', '2025/2026', 'Winter', 'failed', 'second_makeup', 'F'),
    ]);
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({ courseCode: 'ELCT 401', sitting: 'second_makeup' });
  });

  it('does not list a failed course that is being retaken now', () => {
    const { courses } = buildMandatoryCandidates(student, [
      rec('MATH 203', '2025/2026', 'Spring', 'failed', 'regular', 'F'),
      rec('MATH 203', '2026/2027', 'Winter', 'current'),
    ]);
    expect(courses).toEqual([]);
  });

  it('returns an empty list and the student summary for a clean history', () => {
    const result = buildMandatoryCandidates(student, [
      rec('CSEN 102', '2024/2025', 'Winter', 'passed', 'regular', 'A'),
    ]);
    expect(result.courses).toEqual([]);
    expect(result.student).toMatchObject({ studentId: '64-10001', fullName: 'Mariam Khaled' });
  });
});

const chain = (value) => {
  const c = {};
  c.populate = vi.fn(() => c);
  c.sort = vi.fn(() => c);
  c.lean = vi.fn().mockResolvedValue(value);
  return c;
};
const advisingUser = { _id: id(1), role: 'advising_student', isActive: true };
const advisor = { _id: id(2), role: 'advisor', isActive: true };
const coordinator = { _id: id(3), role: 'coordinator', isActive: true };
const normalStudent = { _id: id(4), role: 'normal_student', isActive: true };
const administrator = { _id: id(5), role: 'administrator', isActive: true };

const get = (user, url) => {
  User.findById.mockResolvedValue(user);
  return request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user)}`);
};
const URL = '/api/academic-history/64-10001/mandatory-candidates';

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain([]));
});

describe('GET /api/academic-history/:ref/mandatory-candidates (REQ-061)', () => {
  it('401 without a token', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it.each([
    ['an advising student', advisingUser],
    ['a normal student', normalStudent],
    ['the administrator', administrator],
  ])('403 for %s, before anything is read', async (_label, user) => {
    expect((await get(user, URL)).status).toBe(403);
    expect(Student.findOne).not.toHaveBeenCalled();
    expect(AcademicRecord.find).not.toHaveBeenCalled();
  });

  it.each([
    ['an advisor', advisor],
    ['a coordinator', coordinator],
  ])('lets %s read the candidates of an advising student', async (_label, user) => {
    const res = await get(user, URL);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.student.studentId).toBe('64-10001');
    expect(res.body.data.courses.map((c) => `${c.courseCode}:${c.reason}`)).toEqual([
      'MATH 203:failed',
      'PHYSp 301:unattended',
    ]);
    expect(Student.findOne).toHaveBeenCalledWith({ studentId: '64-10001' });
    expect(AcademicRecord.find).toHaveBeenCalledWith({ student: student._id });
  });

  it('400 when staff use "me" or a malformed reference', async () => {
    expect((await get(advisor, '/api/academic-history/me/mandatory-candidates')).status).toBe(400);
    expect((await get(advisor, '/api/academic-history/abc/mandatory-candidates')).status).toBe(400);
  });

  it('404 for an unknown student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await get(advisor, URL)).status).toBe(404);
  });

  it('403 when the student is not an advising student', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
    );
    expect((await get(advisor, URL)).status).toBe(403);
  });
});
