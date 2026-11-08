import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';
import { getPublishedOfferingForTerm } from '../src/services/offering.service.js';

// Keep every fixture, including failed-run records; never delete or reset a database.
const runId = 'REQ022-QA-' + Date.now();
const checks = [];
const retained = { courseIds: [], offeringIds: [] };
let phase = 'connect';

// Record one independently asserted live behavior after it succeeds.
async function check(name, verify) {
  await verify();
  checks.push(name);
}

// Create unique valid upstream-format codes without assigning real curriculum metadata.
function fixtureCode() {
  // Convert random bytes to uppercase catalogue-prefix letters.
  return (
    'QA' +
    Array.from(randomBytes(18), (value) => String.fromCharCode(65 + (value % 26))).join('') +
    ' 102'
  );
}

// Traverse actual HTTP authentication and persistence, without application mocking.
async function post(data, token) {
  const req = request(app).post('/api/offerings');
  if (token) req.set('Authorization', 'Bearer ' + token);
  return req.send(data);
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  phase = 'indexes';
  await Promise.all([User.init(), Term.init(), Course.init(), Offering.init()]);
  phase = 'fixtures';
  const admin = await User.create({
    email: runId.toLowerCase() + '@guc.edu.eg',
    fullName: runId,
    role: 'administrator',
    passwordHash: 'qa-fixture-not-login-password',
  });
  retained.adminId = String(admin._id);
  let term = await Term.findOne();
  if (!term) {
    const date = new Date('2026-10-05T09:00:00+03:00');
    term = await Term.create({
      academicYear: '2026/2027',
      season: 'Winter',
      termStart: date,
      termEnd: date,
      teachingStart: date,
      teachingEnd: date,
      advisingDeadline: date,
      swapDeadline: date,
    });
  }
  retained.termId = String(term._id);
  const courses = [];
  for (let index = 0; index < 3; index += 1) {
    const course = await Course.create({
      code: fixtureCode(),
      name: 'REQ022 retained synthetic catalogue course',
      creditHours: 3,
      type: 'core',
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
      majors: ['CSEN', 'DMET'],
      recommendedSemesters: [
        { major: 'CSEN', semester: 7 },
        { major: 'DMET', semester: 5 },
      ],
      offeringSeasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
    courses.push(course);
    retained.courseIds.push(String(course._id));
  }
  const beforeCourses = await Course.find({ _id: { $in: retained.courseIds } }).lean();
  const token = signToken(admin);
  // Build independent writable groups with different type-specific capacities.
  const slots = ['lecture', 'tutorial', 'lab'].map((type, index) => ({
    type,
    groupNumber: 1,
    day: 'Saturday',
    startTime: '08:00',
    endTime: '10:00',
    room: 'QA retained room',
    maxCapacity: 30 - index * 5,
  }));
  const data = {
    course: retained.courseIds[0],
    term: retained.termId,
    instructors: ['REQ022 QA instructor'],
    eligibleGroups: [
      { major: 'CS', semester: 7 },
      { major: 'DMET', semester: 5 },
    ],
    isPublished: true,
    slots,
  };
  phase = 'http-and-persistence';
  let stored;
  // Compare HTTP creation and the independently loaded MongoDB document.
  await check('complete creation and independent persistence readback', async () => {
    const created = await post(data, token);
    assert.equal(created.status, 201);
    stored = await Offering.findById(created.body.data.offering._id);
    retained.offeringIds.push(String(stored._id));
    assert.equal(String(stored.course), data.course);
    assert.equal(String(stored.term), data.term);
    assert.deepEqual(stored.instructors, data.instructors);
    assert.equal(stored.isPublished, true);
    assert.deepEqual(
      stored.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
      data.eligibleGroups,
    );
    for (let index = 0; index < slots.length; index += 1) {
      assert.equal(stored.slots[index].assignedCount, 0);
      assert.equal(stored.slots[index].remainingCapacity, slots[index].maxCapacity);
      assert.equal(
        created.body.data.offering.slots[index].remainingCapacity,
        slots[index].maxCapacity,
      );
    }
  });
  // The selected stored term supplies academic year and season.
  await check('academic year and season resolve through the stored term', async () => {
    const linkedTerm = await Term.findById(stored.term);
    assert.equal(linkedTerm.academicYear, term.academicYear);
    assert.equal(linkedTerm.season, term.season);
  });
  // Only the selected published course offering can pass the reusable guard.
  await check('published selected-term guard', async () => {
    assert.equal((await getPublishedOfferingForTerm(stored._id, term._id)).id, stored.id);
    await assert.rejects(getPublishedOfferingForTerm(stored._id, new mongoose.Types.ObjectId()), {
      statusCode: 404,
    });
  });
  // Pair uniqueness remains enforced by the real database index.
  await check('duplicate course-term returns 409', async () =>
    assert.equal((await post(data, token)).status, 409),
  );
  // A catalogue reference must exist before any offering is created.
  await check('missing course returns 404', async () =>
    assert.equal(
      (await post({ ...data, course: String(new mongoose.Types.ObjectId()) }, token)).status,
      404,
    ),
  );
  // Invalid identifiers and the removed stub object fail validation.
  await check('legacy and malformed course inputs return 400', async () => {
    assert.equal(
      (await post({ ...data, course: { code: 'CSEN 102', name: 'Legacy stub' } }, token)).status,
      400,
    );
    assert.equal((await post({ ...data, course: 'bad-id' }, token)).status, 400);
  });
  // An offering cannot be created for an absent term.
  await check('missing term returns 404', async () =>
    assert.equal(
      (await post({ ...data, term: String(new mongoose.Types.ObjectId()) }, token)).status,
      404,
    ),
  );
  // Counts are computed by the server, never accepted from the caller.
  await check('protected count inputs return 400', async () => {
    assert.equal(
      (await post({ ...data, slots: [{ ...slots[0], assignedCount: 1 }] }, token)).status,
      400,
    );
    assert.equal(
      (await post({ ...data, slots: [{ ...slots[0], remainingCapacity: 1 }] }, token)).status,
      400,
    );
  });
  // Authentication failures never reach the mutation boundary.
  await check('missing and invalid authentication return 401', async () => {
    assert.equal((await post(data)).status, 401);
    assert.equal((await post(data, 'invalid-token')).status, 401);
  });
  const raceData = { ...data, course: retained.courseIds[1], isPublished: false };
  let winner;
  // Two concurrent creation requests must retain exactly one offering.
  await check('concurrent duplicates retain exactly one offering', async () => {
    const race = await Promise.all([post(raceData, token), post(raceData, token)]);
    assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);
    winner = race.find((response) => response.status === 201).body.data.offering;
    retained.offeringIds.push(winner._id);
    assert.equal(await Offering.countDocuments({ course: winner.course, term: term._id }), 1);
  });
  // Unpublished creation is allowed, while downstream scheduling access is blocked.
  await check('unpublished offering guard returns 403', async () => {
    await assert.rejects(getPublishedOfferingForTerm(winner._id, term._id), { statusCode: 403 });
  });
  // Lab-only curriculum courses must not acquire a fabricated lecture.
  await check('lab-only creation and persistence', async () => {
    const res = await post(
      { ...data, course: retained.courseIds[2], isPublished: false, slots: [{ ...slots[2] }] },
      token,
    );
    assert.equal(res.status, 201);
    const lab = await Offering.findById(res.body.data.offering._id);
    retained.offeringIds.push(lab.id);
    assert.equal(lab.slots.length, 1);
    assert.equal(lab.slots[0].type, 'lab');
    assert.equal(lab.slots[0].assignedCount, 0);
    assert.equal(lab.slots[0].remainingCapacity, slots[2].maxCapacity);
  });
  // Every referenced catalogue record remains byte-for-byte unchanged.
  await check('offering workflow leaves catalogue metadata unchanged', async () => {
    const afterCourses = await Course.find({ _id: { $in: retained.courseIds } }).lean();
    assert.deepEqual(afterCourses, beforeCourses);
  });
  // No unexpected records are added for validation failures.
  await check('offering count and unique index integrity', async () => {
    assert.equal(
      await Offering.countDocuments({ course: { $in: retained.courseIds }, term: term._id }),
      3,
    );
    const indexes = await Offering.collection.indexes();
    assert.ok(
      indexes.some((index) => index.unique && index.key.course === 1 && index.key.term === 1),
    );
  });
  const result = { status: 'OK', checks: checks.length, cases: checks, runId, retained };
  await writeFile(
    new URL(
      '../../codex-agent-notes/test-logs/req022-catalogue-live-results.json',
      import.meta.url,
    ),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Infrastructure details can include credentials; report only safe diagnostics and retained IDs.
  console.error(
    JSON.stringify({
      status: 'X',
      runId,
      phase,
      retained,
      completedChecks: checks,
      errorName: error.name,
      errorCode: error.code,
      assertion:
        error.code === 'ERR_ASSERTION' ? error.message : 'Connection or database operation failed',
    }),
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
