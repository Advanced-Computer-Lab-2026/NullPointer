import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { buildAcademicHistory, buildTranscript } from '../src/services/academicHistory.service.js';
import { buildTranscriptPdf } from '../src/services/transcriptPdf.service.js';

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
  currentSemester: 3,
  gpa: 2.1,
  completedHours: 34,
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
};

const rec = (courseCode, academicYear, season, status, grade, gradePoint, sitting = 'regular') => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours: 6,
  academicYear,
  season,
  sitting,
  status,
  grade,
  gradePoint,
});

const course = (code, semester) => ({
  code,
  name: `${code} name`,
  type: 'core',
  creditHours: 6,
  recommendedSemesters: [{ major: 'CSEN', semester }],
  prerequisites: [],
  offeringSeasons: ['Winter', 'Spring'],
});

const catalogue = [
  course('CSEN 102', 1),
  course('CSEN 202', 2),
  course('CSEN 301', 3),
  course('CSEN 401', 4),
  course('MATH 101', 1),
];
const records = [
  rec('CSEN 102', '2025/2026', 'Winter', 'passed', 'A', 1.0),
  rec('CSEN 202', '2025/2026', 'Spring', 'failed', 'F', 5),
  rec('CSEN 202', '2025/2026', 'Spring', 'passed', 'C', 3, 'first_makeup'),
  rec('MATH 101', '2025/2026', 'Winter', 'failed', 'F', 5),
  rec('CSEN 301', '2026/2027', 'Winter', 'current'),
];

describe('buildAcademicHistory (REQ-054)', () => {
  it('splits courses into completed, current and remaining using the latest attempt', () => {
    const h = buildAcademicHistory(student, records, catalogue);
    expect(h.completedCourses.map((c) => c.courseCode)).toEqual(['CSEN 102', 'CSEN 202']);
    expect(h.completedCourses[1]).toMatchObject({ grade: 'C', sitting: 'first_makeup' });
    expect(h.currentCourses.map((c) => c.courseCode)).toEqual(['CSEN 301']);
    expect(h.remainingCourses.map((c) => [c.code, c.status])).toEqual([
      ['MATH 101', 'failed'],
      ['CSEN 401', 'not_taken'],
    ]);
    expect(h.remainingCourses[1]).toMatchObject({
      creditHours: 6,
      prerequisites: [],
      offeringSeasons: ['Winter', 'Spring'],
    });
    expect(h.student).toMatchObject({ gpa: 2.1, completedHours: 34, currentSemester: 3 });
    expect(h.student.advisor.fullName).toBe('Hana Adel');
    expect(h.attendedYears).toEqual(['2026/2027', '2025/2026']);
  });

  it('lists no remaining courses (with a note) when the major is not declared', () => {
    const h = buildAcademicHistory({ ...student, major: undefined }, records, catalogue);
    expect(h.remainingCourses).toEqual([]);
    expect(h.remainingNote).toBeTruthy();
  });
});

describe('buildTranscript (REQ-055)', () => {
  it('groups one year by season (Winter first) and sittings in order', () => {
    const t = buildTranscript(student, '2025/2026', records.slice(0, 4));
    expect(t.terms.map((x) => x.season)).toEqual(['Winter', 'Spring']);
    expect(t.terms[1].results.map((r) => r.sitting)).toEqual(['regular', 'first_makeup']);
  });
});

describe('buildTranscriptPdf (REQ-056)', () => {
  it('returns a PDF file', async () => {
    const pdf = await buildTranscriptPdf(buildTranscript(student, '2025/2026', records));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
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
const normalStudent = { _id: id(3), role: 'normal_student', isActive: true };
const get = (user, url) => {
  User.findById.mockResolvedValue(user);
  return request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user)}`);
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
});

describe('academic history endpoints: access', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/api/academic-history/me')).status).toBe(401);
  });

  it('403 for a normal student', async () => {
    expect((await get(normalStudent, '/api/academic-history/me')).status).toBe(403);
  });

  it('lets an advising student view their own history', async () => {
    const res = await get(advisingUser, '/api/academic-history/me');
    expect(res.status).toBe(200);
    expect(res.body.data.student.studentId).toBe('64-10001');
    expect(Student.findOne).toHaveBeenCalledWith({ user: advisingUser._id });
  });

  it("403 when an advising student asks for someone else's history", async () => {
    const res = await get(advisingUser, `/api/academic-history/${id(99)}`);
    expect(res.status).toBe(403);
  });

  it('lets an advisor open an advising student by student ID', async () => {
    const res = await get(advisor, '/api/academic-history/64-10001');
    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith({ studentId: '64-10001' });
  });

  it('400 when an advisor uses "me"', async () => {
    expect((await get(advisor, '/api/academic-history/me')).status).toBe(400);
  });

  it('403 when the student is not an advising student', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
    );
    expect((await get(advisor, '/api/academic-history/64-10001')).status).toBe(403);
  });
});

describe('transcript endpoints', () => {
  const year = '?academicYear=2025%2F2026';

  it('400 without or with a malformed academic year', async () => {
    expect((await get(advisingUser, '/api/academic-history/me/transcript')).status).toBe(400);
    expect(
      (await get(advisingUser, '/api/academic-history/me/transcript?academicYear=2026')).status,
    ).toBe(400);
  });

  it('404 for a year the student did not attend', async () => {
    AcademicRecord.find.mockReturnValue(chain([]));
    expect((await get(advisingUser, `/api/academic-history/me/transcript${year}`)).status).toBe(
      404,
    );
  });

  it('returns the transcript of the selected year', async () => {
    const res = await get(advisingUser, `/api/academic-history/me/transcript${year}`);
    expect(res.status).toBe(200);
    expect(res.body.data.academicYear).toBe('2025/2026');
    expect(AcademicRecord.find).toHaveBeenCalledWith({
      student: student._id,
      academicYear: '2025/2026',
    });
  });

  it('downloads the transcript as a PDF', async () => {
    const res = await get(advisingUser, `/api/academic-history/me/transcript/pdf${year}`)
      .buffer()
      .parse((response, done) => {
        const data = [];
        response.on('data', (chunk) => data.push(chunk));
        response.on('end', () => done(null, Buffer.concat(data)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('keeps a record joined to its course after the course code is renamed', () => {
    const renamed = [{ ...course('CSEN 103', 1), _id: 'c1' }];
    const recs = [{ ...rec('CSEN 102', '2025/2026', 'Winter', 'passed', 'A', 1.0), course: 'c1' }];
    const h = buildAcademicHistory(student, recs, renamed);
    expect(h.remainingCourses).toEqual([]);
    expect(h.completedCourses[0].courseCode).toBe('CSEN 102'); // snapshot only; live data needs populate
  });
});
