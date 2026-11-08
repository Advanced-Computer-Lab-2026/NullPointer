// Runs the supplied 50-row and 10-row CSV fixtures against the seeded non-production catalogue.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { parse } from 'csv-parse/sync';
import app from '../src/app.js';
import Course from '../src/models/Course.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';

const validFixture = 'C:\\Users\\Aly\\Desktop\\courses-valid-50.csv';
const invalidFixture = 'C:\\Users\\Aly\\Desktop\\courses-invalid-10.csv';
const fixtureDir = path.dirname(fileURLToPath(import.meta.url));
const qaCode = `QAT ${String(Date.now()).slice(-4)}`;

// Logs in through the real endpoint and returns the issued bearer token.
async function login(email) {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: env.seedPassword });
  assert.equal(response.status, 200, `Login failed for ${email}: ${response.body.message}`);
  return response.body.data.token;
}

// Builds an authenticated supertest request factory.
const api = (token) => ({
  get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url) => request(app).post(url).set('Authorization', `Bearer ${token}`),
  patch: (url) => request(app).patch(url).set('Authorization', `Bearer ${token}`),
  delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
});

// Parses a fixture only to independently count and compare its specified records.
const parseFixture = (text) => parse(text, { columns: true, skip_empty_lines: true, trim: true });

await connectDB();
try {
  const validBuffer = await fs.readFile(validFixture);
  const invalidBuffer = await fs.readFile(invalidFixture);
  const validRows = parseFixture(validBuffer);
  const invalidRows = parseFixture(invalidBuffer);
  assert.equal(validRows.length, 50, 'The valid fixture must contain 50 data rows');
  assert.equal(invalidRows.length, 10, 'The invalid fixture must contain 10 data rows');
  assert.equal(
    new Set(validRows.map((row) => row.code)).size,
    50,
    'Valid fixture codes must be unique',
  );

  const admin = api(await login('admin@guc.edu.eg'));
  const coordinator = api(await login('coordinator@guc.edu.eg'));

  // Proves catalogue endpoints require a real administrator session.
  assert.equal((await request(app).get('/api/courses')).status, 401);
  assert.equal(
    (
      await coordinator
        .post('/api/courses/import')
        .attach('file', validBuffer, 'courses-valid-50.csv')
    ).status,
    403,
  );

  // Exercises REQ-18 validation and retains the successful course as required by QA policy.
  const invalidCreate = await admin.post('/api/courses').send({ code: qaCode });
  assert.equal(invalidCreate.status, 400);
  const created = await admin.post('/api/courses').send({
    code: qaCode,
    name: 'Fixture QA retained course',
    creditHours: 3,
    lectureHours: 2,
    tutorialHours: 1,
    labHours: 0,
    type: 'elective',
    majors: ['CSEN'],
    recommendedSemesters: [{ major: 'CSEN', semester: 8 }],
    offeringSeasons: ['Winter'],
    prerequisites: [],
  });
  assert.equal(created.status, 201, `REQ-18 create failed: ${created.body.message}`);
  const qaId = created.body.data._id;
  assert.equal((await admin.post('/api/courses').send(created.body.data)).status, 409);

  // Imports every valid supplied row and derives expected create/update counts from the pre-import database state.
  const beforeCodes = await Course.find({ code: { $in: validRows.map((row) => row.code) } })
    .select('code')
    .lean();
  const beforeCount = beforeCodes.length;
  const firstImport = await admin
    .post('/api/courses/import')
    .attach('file', validBuffer, 'courses-valid-50.csv');
  assert.equal(firstImport.status, 200, `Valid fixture import failed: ${firstImport.body.message}`);
  assert.deepEqual(firstImport.body.data, {
    created: 50 - beforeCount,
    updated: beforeCount,
    total: 50,
  });

  // Confirms all 50 specified codes persist exactly once and checks representative optional blanks and prerequisites.
  const persisted = await Course.find({ code: { $in: validRows.map((row) => row.code) } }).lean();
  assert.equal(persisted.length, 50, 'All 50 fixture records must persist exactly once');
  assert.equal(
    new Set(persisted.map((course) => course.code)).size,
    50,
    'No duplicate fixture codes may exist',
  );
  const byCode = new Map(persisted.map((course) => [course.code, course]));
  for (const row of validRows) {
    const course = byCode.get(row.code);
    assert.ok(course, `Missing persisted fixture course ${row.code}`);
    assert.equal(course.name, row.name);
    assert.equal(course.creditHours, Number(row.creditHours));
    assert.equal(course.type, row.type);
    assert.deepEqual(course.majors, row.majors.split('|'));
    assert.deepEqual(course.offeringSeasons, row.offeringSeasons.split('|'));
    assert.deepEqual(course.prerequisites, row.prerequisites ? row.prerequisites.split('|') : []);
  }
  assert.equal(
    byCode.get('TEST 113').lectureHours,
    0,
    'Blank optional hours default to zero for a new course',
  );
  assert.deepEqual(byCode.get('TEST 150').prerequisites, ['TEST 143']);

  // REQ-19 reads the imported catalogue through both list and detail routes.
  const listed = await admin.get('/api/courses?page=1&limit=1000');
  assert.equal(listed.status, 200);
  assert.ok(listed.body.data.some((course) => course.code === 'TEST 101'));
  const test150 = byCode.get('TEST 150');
  const details = await admin.get(`/api/courses/${test150._id}`);
  assert.equal(details.status, 200);
  assert.equal(details.body.data.name, 'Test Sound Elective');
  assert.deepEqual(details.body.data.prerequisites, ['TEST 143']);

  // REQ-20 accepts an update, rejects empty and invalid input, then the re-import restores fixture source values.
  assert.equal((await admin.patch(`/api/courses/${test150._id}`).send({})).status, 400);
  assert.equal(
    (await admin.patch(`/api/courses/${test150._id}`).send({ type: 'not-a-type' })).status,
    400,
  );
  const patched = await admin
    .patch(`/api/courses/${test150._id}`)
    .send({ name: 'Temporary QA update', lectureHours: 9 });
  assert.equal(patched.status, 200);
  assert.equal(
    (await admin.get(`/api/courses/${test150._id}`)).body.data.name,
    'Temporary QA update',
  );

  // Re-import is idempotent: it updates all 50 codes and restores the fixture record without duplicates.
  const secondImport = await admin
    .post('/api/courses/import')
    .attach('file', validBuffer, 'courses-valid-50.csv');
  assert.equal(secondImport.status, 200);
  assert.deepEqual(secondImport.body.data, { created: 0, updated: 50, total: 50 });
  const restored = await Course.findById(test150._id).lean();
  assert.equal(restored.name, 'Test Sound Elective');
  assert.equal(restored.lectureHours, 2);
  assert.equal(
    await Course.countDocuments({ code: { $in: validRows.map((row) => row.code) } }),
    50,
  );

  // Every invalid row must be reported and none of its otherwise unique ERR codes may be written.
  const invalidImport = await admin
    .post('/api/courses/import')
    .attach('file', invalidBuffer, 'courses-invalid-10.csv');
  assert.equal(invalidImport.status, 400);
  assert.equal(invalidImport.body.success, false);
  const errorRows = new Set(
    invalidImport.body.details.map((detail) => Number(detail.path.match(/^row (\d+)/)?.[1])),
  );
  assert.deepEqual(
    [...errorRows].sort((a, b) => a - b),
    Array.from({ length: 10 }, (_, index) => index + 2),
  );
  assert.equal(
    await Course.countDocuments({ code: /^ERR / }),
    0,
    'Invalid fixture import must be strictly atomic',
  );

  // Header and multipart failures must reject before any write.
  const missingHeader = Buffer.from('code,name\nTEST 999,Missing columns');
  assert.equal(
    (await admin.post('/api/courses/import').attach('file', missingHeader, 'missing-header.csv'))
      .status,
    400,
  );
  assert.equal((await admin.post('/api/courses/import')).status, 400);
  assert.equal(
    (await admin.post('/api/courses/import').attach('file', validBuffer, 'courses.txt')).status,
    400,
  );

  // REQ-21 blocks deletion of a fixture prerequisite and preserves both records.
  const blockedDelete = await admin.delete(`/api/courses/${byCode.get('TEST 101')._id}`);
  assert.equal(blockedDelete.status, 409);
  assert.ok(
    blockedDelete.body.details.some(
      (detail) => detail.path === 'prerequisites' && detail.message.startsWith('TEST 104'),
    ),
  );
  assert.ok(await Course.exists({ _id: byCode.get('TEST 101')._id }));
  assert.ok(await Course.exists({ _id: qaId }));

  console.log(
    JSON.stringify({
      status: 'OK',
      validRows: 50,
      invalidRows: 10,
      preexistingFixtureRows: beforeCount,
      retainedQaCode: qaCode,
    }),
  );
} finally {
  await disconnectDB();
  await mongoose.disconnect();
}
