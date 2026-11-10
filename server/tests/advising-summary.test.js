import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { getBachelorProjectEligibility } from '../src/services/bachelorProject.service.js';
import { ROLES } from '../src/config/constants.js';

// The models and the eligibility lookup are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/services/bachelorProject.service.js', () => ({
    getBachelorProjectEligibility: vi.fn(),
}));

const STUDENT_ID = '64b0000000000000000000a1';

const makeUser = (role) => ({
    _id: '64b000000000000000000001',
    email: 'user@guc.edu.eg',
    fullName: 'Test User',
    role,
    isActive: true,
});

const advisingStudentDoc = (overrides = {}) => ({
    _id: STUDENT_ID,
    studentId: '64-10001',
    user: { role: ROLES.ADVISING_STUDENT, fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
    major: 'CS',
    currentSemester: 3,
    gpa: 2.1,
    advisingReasons: ['Transfer'],
    workflowStatus: 'Draft',
    ...overrides,
});

const ELIGIBILITY = {
    eligible: false,
    reasons: ['English courses not passed: AS 102'],
    failedCourses: [],
    incompleteCourses: [],
    missingEnglishCourses: ['AS 102'],
};

// Student.findById(...).populate(...).lean() resolves to `doc`.
const studentFindReturns = (doc) =>
    Student.findById.mockReturnValue({
        populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(doc) }),
    });

const getSummary = (user, id = STUDENT_ID) => {
    User.findById.mockResolvedValue(user);
    return request(app)
        .get(`/api/advising-students/${id}/advising-summary`)
        .set('Authorization', `Bearer ${signToken(user)}`);
};

beforeEach(() => {
    vi.clearAllMocks();
    RevokedToken.exists.mockResolvedValue(null);
    getBachelorProjectEligibility.mockResolvedValue(ELIGIBILITY);
});

describe('GET /api/advising-students/:id/advising-summary (REQ-059)', () => {
    it('rejects a request without a token', async () => {
        const res = await request(app).get(`/api/advising-students/${STUDENT_ID}/advising-summary`);
        expect(res.status).toBe(401);
    });

    it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT])('rejects a %s', async (role) => {
        const res = await getSummary(makeUser(role));
        expect(res.status).toBe(403);
        expect(Student.findById).not.toHaveBeenCalled();
    });

    it('rejects an invalid student id', async () => {
        const res = await getSummary(makeUser(ROLES.ADVISOR), 'abc');
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Invalid student id');
    });

    it('returns 404 when the student does not exist', async () => {
        studentFindReturns(null);
        const res = await getSummary(makeUser(ROLES.ADVISOR));
        expect(res.status).toBe(404);
    });

    it('returns 404 for a student who is not an advising student', async () => {
        studentFindReturns(advisingStudentDoc({ user: { role: ROLES.NORMAL_STUDENT } }));
        const res = await getSummary(makeUser(ROLES.ADVISOR));
        expect(res.status).toBe(404);
    });

    it.each([ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
        'lets a %s read the summary',
        async (role) => {
            studentFindReturns(advisingStudentDoc());
            const res = await getSummary(makeUser(role));
            expect(res.status).toBe(200);
            expect(res.body.data).toEqual({
                student: {
                    studentId: '64-10001',
                    fullName: 'Ahmed Hassan',
                    email: 'ahmed@student.guc.edu.eg',
                    major: 'CS',
                    currentSemester: 3,
                },
                advisingReason: ['Transfer'],
                creditHourAllowance: {
                    hours: 34,
                    standardHours: 34,
                    onProbation: false,
                    canReceiveIncrease: true,
                },
                scheduleStatus: 'Draft',
                bachelorProject: ELIGIBILITY,
            });
        },
    );

    it('reduces the allowance for a probation student and shows Not Started without a status', async () => {
        studentFindReturns(
            advisingStudentDoc({
                currentSemester: 4,
                gpa: 3.8,
                advisingReasons: ['Probation'],
                workflowStatus: undefined,
            }),
        );
        const res = await getSummary(makeUser(ROLES.ADVISOR));
        expect(res.body.data.creditHourAllowance).toEqual({
            hours: 26,
            standardHours: 34,
            onProbation: true,
            canReceiveIncrease: false,
        });
        expect(res.body.data.scheduleStatus).toBe('Not Started');
    });

    it('gives no allowance for a semester the workbook does not define', async () => {
        studentFindReturns(advisingStudentDoc({ currentSemester: 2 }));
        const res = await getSummary(makeUser(ROLES.ADVISOR));
        expect(res.body.data.creditHourAllowance.hours).toBeNull();
    });
});