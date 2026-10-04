import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { ROLES } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({
  default: { findById: vi.fn(), find: vi.fn() },
}));

const makeUser = (role) => ({ _id: '64b000000000000000000001', role, isActive: true });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);

const ID = '64b0000000000000000000aa';

// A stand-in for a saved Mongoose document: set() merges fields, save() returns the document.
const makeCourse = (overrides = {}) => {
  const doc = {
    code: 'CSEN 301',
    name: 'Data Structures',
    creditHours: 6,
    type: 'core',
    majors: ['CSEN', 'DMET'],
    recommendedSemesters: [{ major: 'CSEN', semester: 3 }],
    offeringSeasons: ['Winter'],
    prerequisites: [],
    ...overrides,
  };
  doc.set = vi.fn((changes) => Object.assign(doc, changes));
  doc.save = vi.fn(async () => doc);
  return doc;
};

const patch = (body, user, id = ID) => {
  const req = request(app).patch(`/api/courses/${id}`);
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  return req.send(body);
};

let course;

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  course = makeCourse();
  Course.findById.mockResolvedValue(course);
  Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([]) }); // no existing courses by default
});

describe('REQ-20 - PATCH /api/courses/:id', () => {
  it('1. administrator can update a course', async () => {
    const res = await patch({ name: 'Data Structures and Algorithms' }, admin);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Data Structures and Algorithms');
    expect(course.save).toHaveBeenCalledTimes(1);
  });

  it('2. only the sent fields are changed', async () => {
    await patch({ creditHours: 7 }, admin);
    expect(course.set).toHaveBeenCalledWith({ creditHours: 7 });
  });

  it('3. rejects request without authentication', async () => {
    const res = await patch({ name: 'X' });
    expect(res.status).toBe(401);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('4. rejects logged-in non-administrator', async () => {
    const res = await patch({ name: 'X' }, student);
    expect(res.status).toBe(403);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('5. rejects an empty body', async () => {
    const res = await patch({}, admin);
    expect(res.status).toBe(400);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('6. rejects changing the course code', async () => {
    const res = await patch({ code: 'CSEN 999' }, admin);
    expect(res.status).toBe(400);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('7. returns 404 for an unknown id', async () => {
    Course.findById.mockResolvedValue(null);
    const res = await patch({ name: 'X' }, admin);
    expect(res.status).toBe(404);
  });

  it('8. returns 400 for a malformed id', async () => {
    const castError = Object.assign(new Error('Cast failed'), { name: 'CastError', path: '_id' });
    Course.findById.mockRejectedValue(castError);
    const res = await patch({ name: 'X' }, admin, 'not-an-id');
    expect(res.status).toBe(400);
  });

  it('9. rejects negative credit hours', async () => {
    const res = await patch({ creditHours: -1 }, admin);
    expect(res.status).toBe(400);
  });

  it('10. rejects invalid course type', async () => {
    const res = await patch({ type: 'invalid-type' }, admin);
    expect(res.status).toBe(400);
  });

  it('11. rejects invalid major', async () => {
    const res = await patch({ majors: ['INVALID_MAJOR'] }, admin);
    expect(res.status).toBe(400);
  });

  it('12. rejects duplicate offering seasons', async () => {
    const res = await patch({ offeringSeasons: ['Winter', 'Winter'] }, admin);
    expect(res.status).toBe(400);
  });

  it('13. rejects a core course left without a recommended semester', async () => {
    const res = await patch({ type: 'core', recommendedSemesters: [] }, admin);
    expect(res.status).toBe(400);
  });

  it('14. rejects switching an elective to core when it has no recommended semester', async () => {
    Course.findById.mockResolvedValue(makeCourse({ type: 'elective', recommendedSemesters: [] }));
    const res = await patch({ type: 'core' }, admin);
    expect(res.status).toBe(400);
  });

  it('15. rejects removing a major that a recommended semester still uses', async () => {
    const res = await patch({ majors: ['DMET'] }, admin);
    expect(res.status).toBe(400);
  });

  it('16. rejects a course that becomes its own prerequisite', async () => {
    const res = await patch({ prerequisites: ['CSEN 301'] }, admin);
    expect(res.status).toBe(400);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('17. rejects a prerequisite that does not exist', async () => {
    const res = await patch({ prerequisites: ['CSEN 202'] }, admin);
    expect(res.status).toBe(400);
    expect(course.save).not.toHaveBeenCalled();
  });

  it('18. accepts a prerequisite that exists', async () => {
    Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([{ code: 'CSEN 202' }]) });
    const res = await patch({ prerequisites: ['CSEN 202'] }, admin);
    expect(res.status).toBe(200);
  });

  it('19. does not look up prerequisites when they are not being changed', async () => {
    await patch({ name: 'Renamed' }, admin);
    expect(Course.find).not.toHaveBeenCalled();
  });

  it('20. strips unknown fields', async () => {
    await patch({ name: 'Renamed', somethingRandom: 'should disappear' }, admin);
    expect(course.set).toHaveBeenCalledWith({ name: 'Renamed' });
  });
  it('21. rejects an invalid recommended semester', async () => {
  const res = await patch(
    {
      recommendedSemesters: [
        { major: 'CSEN', semester: 11 },
      ],
    },
    admin,
  );

  expect(res.status).toBe(400);
  expect(course.save).not.toHaveBeenCalled();
});
});
