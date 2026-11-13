import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { requestExtraHours } from '../src/services/extraHours.service.js';
import { ROLES } from '../src/config/constants.js';
import { IDS, world, asAdvisor } from './helpers/extraHoursWorld.js';

// REQ-060: the bachelor-project mode of requestExtraHours. Same mocks as extraHours.request.test.js.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), countDocuments: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({ findTermById: vi.fn(), findOpenAdvisingTerm: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const advisor = { _id: IDS.advisor, role: ROLES.ADVISOR, fullName: 'Hana Adel' };
const coordinator = { _id: '64b0000000000000000000c0', role: ROLES.COORDINATOR, fullName: 'Karim Coordinator' };
const input = { termId: IDS.term, courseIds: [IDS.newCourse] }; // 3 hours at 800 EGP, as in extraHours.request.test.js
const bachelor = { bachelorProject: true, projectHours: 20 };
const saved = () => ExtraHoursRequest.create.mock.calls[0][0][0];

beforeEach(() => vi.clearAllMocks());

describe('requestExtraHours in bachelor-project mode (REQ-060)', () => {
  it('accepts courses that fit within the allowance and charges all their hours', async () => {
    world({ draftHours: 0 }); // semester 5: allowance 30; 3 + 20 project hours = 23, which fits
    await requestExtraHours(advisor, '64-10001', input, bachelor);
    expect(saved()).toMatchObject({ totalHours: 3, totalCost: 2400, bachelorProject: true, projectHours: 20 });
    expect(saved().eligibility.projectedHours).toBe(23);
  });

  it('refuses when the project hours plus the courses go over 34', async () => {
    world({ draftHours: 12 }); // 12 + 3 + 20 = 35
    await expect(requestExtraHours(advisor, '64-10001', input, bachelor)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/absolute maximum is 34/),
    });
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('lets a Coordinator make the request, and only in bachelor-project mode', async () => {
    world({ draftHours: 0 });
    await requestExtraHours(coordinator, '64-10001', input, bachelor);
    expect(saved().requestedBy).toBe(coordinator._id);

    vi.clearAllMocks();
    world({ draftHours: 0 });
    await expect(requestExtraHours(coordinator, '64-10001', input)).rejects.toMatchObject({ statusCode: 403 });
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('keeps refusing a normal request whose courses fit, and the HTTP body cannot switch the mode on', async () => {
    world({ draftHours: 0 });
    const url = '/api/extra-hours/students/64-10001';
    const normal = await request(app).post(url).set('Authorization', asAdvisor()).send({ courseIds: [IDS.newCourse] });
    expect(normal.status).toBe(400);
    expect(normal.body.message).toMatch(/fit within the student's allowance/);

    // the route's validate() strips unknown fields, so these never reach the service
    const sneaky = await request(app)
      .post(url)
      .set('Authorization', asAdvisor())
      .send({ courseIds: [IDS.newCourse], bachelorProject: true, projectHours: 20 });
    expect(sneaky.status).toBe(400);
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });
});