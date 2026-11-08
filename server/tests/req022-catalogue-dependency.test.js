import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';

const courseId = '64b000000000000000000021';
const termId = '64b000000000000000000022';
const admin = { _id: courseId, role: 'administrator', isActive: true };

// Build a full catalogue dependency with explicitly synthetic credit data.
function catalogueData() {
  return {
    code: 'DMET 502',
    name: 'Computer Graphics',
    creditHours: 6,
    type: 'core',
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    majors: ['CSEN', 'DMET'],
    recommendedSemesters: [
      { major: 'DMET', semester: 5 },
      { major: 'CSEN', semester: 7 },
    ],
    offeringSeasons: ['Winter', 'Spring', 'Summer'],
    prerequisites: ['CSEN 202', 'CSEN 301'],
  };
}

// Build a writable offering referencing existing catalogue and term identities.
function offeringData(types = ['lab']) {
  return {
    course: courseId,
    term: termId,
    instructors: ['QA instructor'],
    eligibleGroups: [{ major: 'CS', semester: 7 }],
    isPublished: false,
    // Each selected teaching type is an independent group in the payload.
    slots: types.map((type) => ({
      type,
      groupNumber: 1,
      day: 'Saturday',
      startTime: '08:00',
      endTime: '10:00',
      room: 'QA room',
      maxCapacity: 20,
    })),
  };
}

// Restore isolated persistence boundaries before each case.
beforeEach(() => {
  vi.restoreAllMocks();
});

// Group schema compatibility checks at the offering's catalogue dependency boundary.
describe('REQ022 complete catalogue dependency', () => {
  // Validate the supplied shared model without implementing catalogue CRUD.
  it('preserves full metadata and different recommended semesters for each major', () => {
    const course = new Course(catalogueData());
    expect(course.validateSync()).toBeUndefined();
    expect(course.toObject()).toMatchObject(catalogueData());
    expect(course.recommendedSemesters[0]._id).toBeUndefined();
  });

  // Exercise boundary failures that would make the catalogue reference invalid.
  it.each([
    ['creditHours', undefined],
    ['creditHours', -1],
    ['type', undefined],
    ['type', 'unknown'],
    ['lectureHours', -1],
    ['tutorialHours', -1],
    ['labHours', -1],
    ['majors', ['MET']],
    ['offeringSeasons', ['Autumn']],
    ['recommendedSemesters', [{ major: 'DMET', semester: 0 }]],
    ['recommendedSemesters', [{ major: 'CSEN', semester: 11 }]],
    ['recommendedSemesters', [{ major: 'MET', semester: 7 }]],
    // Mutate one catalogue dependency field per case.
  ])('rejects invalid catalogue %s %j', (field, value) => {
    expect(new Course({ ...catalogueData(), [field]: value }).validateSync()).toBeDefined();
  });

  // Teaching-hour fields are required and must account for all credit hours.
  it('requires a complete teaching-hour breakdown', () => {
    const course = new Course({
      code: ' CSEN 102 ',
      name: ' Catalogue fixture ',
      creditHours: 3,
      lectureHours: 1,
      tutorialHours: 1,
      labHours: 1,
      type: 'elective',
      recommendedSemesters: [{ major: 'CSEN', semester: 1 }],
    });
    expect(course.validateSync()).toBeUndefined();
    expect(course.toObject()).toMatchObject({
      code: 'CSEN 102',
      name: 'Catalogue fixture',
      creditHours: 3,
      lectureHours: 1,
      tutorialHours: 1,
      labHours: 1,
      recommendedSemesters: [{ major: 'CSEN', semester: 1 }],
      prerequisites: [],
    });
  });
});

// Group real HTTP creation checks while isolating database persistence only.
describe('REQ022 exact creation scope after catalogue integration', () => {
  // Authenticate real JWT middleware and isolate only persistence methods.
  beforeEach(() => {
    vi.spyOn(User, 'findById').mockResolvedValue(admin);
    vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
    vi.spyOn(Term, 'findById').mockResolvedValue({ _id: termId });
    vi.spyOn(Course, 'findById').mockResolvedValue(
      new Course({ _id: courseId, ...catalogueData() }),
    );
    // Preserve real document validation and response virtuals behind the mocked database write.
    vi.spyOn(Offering, 'create').mockImplementation(async (data) => {
      const offering = new Offering(data);
      await offering.validate();
      return offering;
    });
  });

  // Send through real HTTP, authentication, authorization, validation and controller layers.
  async function post(data = offeringData()) {
    return request(app)
      .post('/api/offerings')
      .set('Authorization', `Bearer ${signToken(admin)}`)
      .send(data);
  }

  // Curriculum permits lab-only courses; no undocumented teaching-type prerequisite is imposed.
  it.each([
    [['lab']],
    [['tutorial']],
    [['lecture']],
    [['lab', 'tutorial']],
    [['lecture', 'lab']],
    [['lecture', 'tutorial']],
    [['lecture', 'tutorial', 'lab']],
    // Verify every nonempty combination using actual model and HTTP validation.
  ])('creates an offering with only the selected groups %j', async (types) => {
    const createCourse = vi.spyOn(Course, 'create');
    const updateCourse = vi.spyOn(Course, 'findOneAndUpdate');
    const res = await post(offeringData(types));
    expect(res.status).toBe(201);
    expect(res.body.data.offering.course).toBe(courseId);
    expect(res.body.data.offering.term).toBe(termId);
    expect(res.body.data.offering.slots.map((slot) => slot.type)).toEqual(types);
    for (const slot of res.body.data.offering.slots) {
      expect(slot.assignedCount).toBe(0);
      expect(slot.remainingCapacity).toBe(20);
    }
    expect(createCourse).not.toHaveBeenCalled();
    expect(updateCourse).not.toHaveBeenCalled();
  });

  // Removed stub input must be rejected instead of silently creating catalogue records.
  it.each(['not-an-id', { code: 'CSEN 102', name: 'Introduction to Computer Science' }])(
    'rejects legacy or malformed course input %j before any lookup',
    // Assert invalid inputs never cross the persistence boundary.
    async (course) => {
      const res = await post({ ...offeringData(), course });
      expect(res.status).toBe(400);
      expect(Course.findById).not.toHaveBeenCalled();
      expect(Offering.create).not.toHaveBeenCalled();
    },
  );

  // Missing catalogue data receives the standard not-found envelope without an offering write.
  it('reports a missing catalogue course through HTTP', async () => {
    Course.findById.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, message: 'Catalogue course not found' });
    expect(Offering.create).not.toHaveBeenCalled();
  });

  // A logged-out JWT is rejected before either catalogue lookup or offering creation.
  it('blocks a revoked token at the merged authentication boundary', async () => {
    RevokedToken.exists.mockResolvedValue({ _id: courseId });
    expect((await post()).status).toBe(401);
    expect(Course.findById).not.toHaveBeenCalled();
    expect(Offering.create).not.toHaveBeenCalled();
  });
});
