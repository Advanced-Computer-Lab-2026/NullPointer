import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ReminderLog from '../src/models/ReminderLog.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { sendEmail } from '../src/utils/sendEmail.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { chain } from './helpers/graduationPlan.fixtures.js';

// REQ-118: POST /api/terms/:termId/standings, the Administrator's trigger on the Terms page (a Coordinator may call it
// too). The route, validation, controller and service are real; the models and the mailer are mocked.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/ReminderLog.js', () => ({ default: { create: vi.fn(), deleteOne: vi.fn() } }));
vi.mock('../src/utils/sendEmail.js', () => ({ sendEmail: vi.fn() }));

const TERM_ID = '64b0000000000000000000a1';
const PREVIOUS_ID = '64b0000000000000000000a0';
const STAFF_ID = '64b0000000000000000000f1';
const spring = {
  _id: TERM_ID,
  season: 'Spring',
  academicYear: '2025/2026',
  termStart: new Date('2026-02-08'),
  termEnd: new Date('2026-06-10'),
};
const url = (id = TERM_ID) => `/api/terms/${id}/standings`;

const loginAs = (role) => {
  User.findById.mockResolvedValue({ _id: STAFF_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: STAFF_ID, email: 'staff@guc.edu.eg', fullName: 'Staff', role })}`;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  RevokedToken.exists.mockResolvedValue(null);
  Term.findById.mockReturnValue(chain(spring));
  Term.find.mockReturnValue(chain([{ _id: PREVIOUS_ID, termEnd: new Date('2026-01-25') }]));
  User.find.mockReturnValue(
    chain([
      { _id: 'u1', fullName: 'Layla Samir', email: 'layla@student.guc.edu.eg' },
      { _id: 'u2', fullName: 'Omar Adel', email: 'omar@student.guc.edu.eg' },
    ]),
  );
  Student.find.mockReturnValue(
    chain([
      { _id: 'st1', user: 'u1', studentId: '64-1001', academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: PREVIOUS_ID },
      { _id: 'st2', user: 'u2', studentId: '64-1002', academicStanding: 'Good Academic Standing', probationStreak: 1, lastStandingTerm: PREVIOUS_ID },
    ]),
  );
  Student.updateOne.mockResolvedValue({ matchedCount: 1 });
  ReminderLog.create.mockResolvedValue({});
  sendEmail.mockResolvedValue({ messageId: 'm1' });
});

describe('POST /api/terms/:termId/standings (REQ-118)', () => {
  it('401 without a login', async () => {
    const res = await request(app).post(url());
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR])('403 for %s', async (role) => {
    const res = await request(app).post(url()).set('Authorization', loginAs(role));
    expect(res.status).toBe(403);
    expect(Term.findById).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each([ROLES.ADMINISTRATOR, ROLES.COORDINATOR])(
    'lets the %s record the standings: counts each student and emails the second probation semester',
    async (role) => {
      const res = await request(app).post(url()).set('Authorization', loginAs(role));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        data: {
          term: { id: TERM_ID, label: 'Spring 2025/2026' },
          recorded: 2,
          onProbation: 1,
          reset: 1,
          alreadyRecorded: 0,
          warned: [{ studentId: '64-1001', email: 'layla@student.guc.edu.eg' }],
          failed: [],
        },
      });
      expect(Term.findById).toHaveBeenCalledWith(TERM_ID);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'layla@student.guc.edu.eg' }));
      expect(Student.updateOne).toHaveBeenCalledWith(
        { _id: 'st1', lastStandingTerm: PREVIOUS_ID },
        { $set: { probationStreak: 2, lastStandingTerm: TERM_ID, probationWarningSentAt: null } },
      );
      expect(Student.updateOne).toHaveBeenCalledWith(
        { _id: 'st2', lastStandingTerm: PREVIOUS_ID },
        { $set: { probationStreak: 0, lastStandingTerm: TERM_ID, probationWarningSentAt: null } },
      );
    },
  );

  it('still answers 200 and lists the student when the email fails', async () => {
    sendEmail.mockRejectedValue(new Error('SMTP down'));
    const res = await request(app).post(url()).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(200);
    expect(res.body.data.warned).toEqual([]);
    expect(res.body.data.failed).toEqual([{ studentId: '64-1001', email: 'layla@student.guc.edu.eg' }]);
    expect(ReminderLog.deleteOne).toHaveBeenCalled();
  });

  it('400 for an id that is not a valid id', async () => {
    const res = await request(app).post(url('nope')).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(400);
    expect(Term.findById).not.toHaveBeenCalled();
  });

  it('404 for a term that does not exist', async () => {
    Term.findById.mockReturnValue(chain(null));
    const res = await request(app).post(url()).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Term not found');
  });

  it('400 for a Summer term, which is not a semester', async () => {
    Term.findById.mockReturnValue(chain({ ...spring, season: 'Summer' }));
    const res = await request(app).post(url()).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Only a Winter or Spring semester counts towards probation');
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('409 for a semester that has not started yet', async () => {
    Term.findById.mockReturnValue(chain({ ...spring, termStart: new Date(Date.now() + 86400000) }));
    const res = await request(app).post(url()).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This semester has not started yet, so its standings cannot be recorded');
  });
});
