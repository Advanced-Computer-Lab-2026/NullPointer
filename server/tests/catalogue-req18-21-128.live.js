// Runs retained-record smoke checks for the seeded catalogue requirements against the configured non-production database.
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';

// Gets a real administrator token through the normal login route.
async function loginAsAdministrator() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@guc.edu.eg', password: env.seedPassword });
  assert.equal(response.status, 200, `Administrator login failed: ${response.body.message}`);
  return response.body.data.token;
}

// Sends an authenticated request using the real administrator token.
const asAdmin = (token) => ({
  get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url) => request(app).post(url).set('Authorization', `Bearer ${token}`),
  patch: (url) => request(app).patch(url).set('Authorization', `Bearer ${token}`),
  delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
});

// Builds a complete curriculum-shaped catalogue record for an unused QA code.
const coursePayload = (code, name) => ({
  code,
  name,
  creditHours: 3,
  lectureHours: 2,
  tutorialHours: 1,
  labHours: 0,
  type: 'elective',
  majors: ['CSEN'],
  recommendedSemesters: [{ major: 'CSEN', semester: 8 }],
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: [],
});

// Serializes rows in the CSV contract used by the importer.
const csv = (...rows) =>
  [
    'code,name,creditHours,type,majors,recommendedSemesters,offeringSeasons,prerequisites,lectureHours,tutorialHours,labHours',
    ...rows,
  ].join('\n');

// Converts a payload into one RFC-4180-safe, comma-delimited row for the test values used here.
const csvRow = (course) =>
  [
    course.code,
    course.name,
    course.creditHours,
    course.type,
    course.majors.join('|'),
    course.recommendedSemesters.map(({ major, semester }) => `${major}:${semester}`).join('|'),
    course.offeringSeasons.join('|'),
    course.prerequisites.join('|'),
    course.lectureHours,
    course.tutorialHours,
    course.labHours,
  ].join(',');

const suffix = String(Date.now()).slice(-4);
const primaryCode = `QA ${suffix}`;
const importedCode = `QB ${suffix}`;
const atomicCode = `QC ${suffix}`;

await connectDB();
try {
  const token = await loginAsAdministrator();
  const api = asAdmin(token);

  // Covers unauthenticated rejection before any catalogue mutation.
  assert.equal((await request(app).get('/api/courses')).status, 401);

  // Covers seeded catalogue discovery and pagination through the HTTP API.
  const list = await api.get('/api/courses?page=1&limit=5');
  assert.equal(list.status, 200, `Catalogue list failed: ${list.body.message}`);
  assert.equal(list.body.success, true);
  assert.ok(Array.isArray(list.body.data));
  assert.ok(list.body.meta.total > 0, 'Seeded catalogue was unexpectedly empty');

  // Covers required-field validation without persisting a malformed course.
  const malformed = await api.post('/api/courses').send({ code: primaryCode });
  assert.equal(malformed.status, 400);

  // Creates a retained record with every required curriculum field.
  const created = await api.post('/api/courses').send(coursePayload(primaryCode, 'QA live create'));
  assert.equal(created.status, 201, `Course creation failed: ${created.body.message}`);
  assert.equal(created.body.data.code, primaryCode);
  const primaryId = created.body.data._id;

  // Reads the newly created record through the public catalogue details route.
  const details = await api.get(`/api/courses/${primaryId}`);
  assert.equal(details.status, 200);
  assert.deepEqual(details.body.data.offeringSeasons, ['Winter', 'Spring']);

  // Updates fields without replacing the retained record's identifier.
  const updated = await api
    .patch(`/api/courses/${primaryId}`)
    .send({ name: 'QA live updated', type: 'huma' });
  assert.equal(updated.status, 200, `Course update failed: ${updated.body.message}`);
  assert.equal(updated.body.data.name, 'QA live updated');
  assert.equal(updated.body.data.type, 'huma');

  // Rejects an empty update body without changing the retained record.
  const emptyUpdate = await api.patch(`/api/courses/${primaryId}`).send({});
  assert.equal(emptyUpdate.status, 400);

  // Imports one update and one new course from an in-memory CSV file.
  const importUpdate = {
    ...coursePayload(primaryCode, 'QA import updated'),
    type: 'core',
    lectureHours: 3,
  };
  const importNew = coursePayload(importedCode, 'QA import created');
  const imported = await api
    .post('/api/courses/import')
    .attach('file', Buffer.from(csv(csvRow(importUpdate), csvRow(importNew))), 'qa-courses.csv');
  assert.equal(imported.status, 200, `CSV import failed: ${imported.body.message}`);
  assert.deepEqual(imported.body.data, { created: 1, updated: 1, total: 2 });
  const readImported = await Course.findOne({ code: importedCode }).lean();
  assert.ok(readImported, 'CSV-created record was not persisted');
  const readUpdated = await Course.findOne({ code: primaryCode }).lean();
  assert.equal(readUpdated.name, 'QA import updated');
  assert.equal(readUpdated.lectureHours, 3);

  // Rejects malformed CSV input with row-level errors and does not persist its valid companion row.
  const invalidImport = await api
    .post('/api/courses/import')
    .attach(
      'file',
      Buffer.from(
        csv(
          csvRow(coursePayload(atomicCode, 'Must not persist')),
          csvRow({ ...coursePayload(`QD ${suffix}`, 'Bad row'), type: 'invalid' }),
        ),
      ),
      'qa-invalid.csv',
    );
  assert.equal(invalidImport.status, 400);
  assert.equal(invalidImport.body.success, false);
  assert.ok(invalidImport.body.details.some((detail) => detail.path === 'row 3: type'));
  assert.equal(
    await Course.exists({ code: atomicCode }),
    null,
    'Invalid import partially persisted a valid row',
  );

  // Rejects a missing multipart file before it reaches the importer.
  const missingFile = await api.post('/api/courses/import');
  assert.equal(missingFile.status, 400);

  // Uses a seeded offering to verify that in-use courses cannot be deleted, preserving all records.
  const offering = await Offering.findOne().select('course').lean();
  assert.ok(offering?.course, 'Seeded data has no offering available for the delete guard check');
  const blockedDelete = await api.delete(`/api/courses/${offering.course}`);
  assert.equal(blockedDelete.status, 409);
  assert.equal(blockedDelete.body.success, false);

  console.log(JSON.stringify({ status: 'OK', primaryCode, importedCode, retained: 2 }));
} finally {
  await disconnectDB();
  await mongoose.disconnect();
}
