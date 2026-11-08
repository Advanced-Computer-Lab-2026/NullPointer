import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { hashPassword } from '../src/utils/password.js';
import { assertDeadlineOpen } from '../src/utils/deadline.js';
import { getPublishedOfferingForTerm } from '../src/services/offering.service.js';
import { offeringPayload, slotPayload, termPayload } from './feature-fixtures.js';

const liveDescribe = process.env.QA_LIVE_DB === '1' ? describe : describe.skip;
const isolatedName = `uss_qa_20261003_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
let token;
let termId;
let offeringId;
let connected = false;

// Refuses any fixture write or cleanup against a different database.
function assertIsolatedDatabase() {
  if (
    !/^uss_qa_20261003_[a-f0-9]{16}$/.test(isolatedName) ||
    mongoose.connection.name !== isolatedName
  ) {
    throw new Error('QA database isolation guard failed');
  }
}

// Sends administrator actions through the real login-issued token.
function authenticated(method, path) {
  return request(app)[method](path).set('Authorization', `Bearer ${token}`);
}

liveDescribe('Live isolated MongoDB REQ-016/017/022/023 integration', () => {
  // Opens a unique database, pings before writes, and waits for uniqueness indexes.
  beforeAll(async () => {
    let timeout;
    try {
      await Promise.race([
        mongoose.connect(env.mongoUri, {
          dbName: isolatedName,
          autoIndex: false,
          autoCreate: false,
          serverSelectionTimeoutMS: 5000,
          connectTimeoutMS: 5000,
        }),
        // Bounds DNS as well as driver connection selection.
        new Promise((_resolve, reject) => {
          timeout = setTimeout(() => reject(new Error('QA connection timeout')), 12000);
        }),
      ]);
      connected = true;
      await mongoose.connection.db.command({ ping: 1 });
      assertIsolatedDatabase();
      await Promise.all([
        User.createIndexes(),
        Term.createIndexes(),
        Course.createIndexes(),
        Offering.createIndexes(),
      ]);
      await User.create({
        email: 'qa.admin@guc.edu.eg',
        fullName: 'QA administrator',
        role: 'administrator',
        passwordHash: await hashPassword('QaFixturePassword123!'),
      });
      const login = await request(app).post('/api/auth/login').send({
        email: 'qa.admin@guc.edu.eg',
        password: 'QaFixturePassword123!',
      });
      expect(login.status).toBe(200);
      expect(login.body.data.user.passwordHash).toBeUndefined();
      token = login.body.data.token;
      console.log(`QA live isolated database: ${isolatedName}; ping and real login succeeded`);
    } catch {
      throw new Error('Live QA setup failed (connection details suppressed)');
    } finally {
      clearTimeout(timeout);
    }
  }, 30000);

  // Drops only this run's verified isolated fixture database, never configured data.
  afterAll(async () => {
    try {
      if (connected) {
        assertIsolatedDatabase();
        await mongoose.connection.dropDatabase();
        console.log(`QA isolated fixture cleanup complete: ${isolatedName}`);
      }
    } finally {
      await mongoose.disconnect();
    }
  }, 15000);

  // Persists the administrator-created term and verifies UTC dates and unique identity.
  it('REQ-016 creates real term and rejects duplicate year/season', async () => {
    assertIsolatedDatabase();
    const created = await authenticated('post', '/api/terms').send(termPayload());
    expect(created.status).toBe(201);
    termId = created.body.data.term._id;
    const stored = await Term.findById(termId);
    expect(stored.termStart.toISOString()).toBe('2026-08-31T21:00:00.000Z');
    expect(stored.createdAt).toBeInstanceOf(Date);
    const duplicate = await authenticated('post', '/api/terms').send(termPayload());
    expect(duplicate.status).toBe(409);
    expect(await Term.countDocuments()).toBe(1);
  });

  // Updates persisted expired deadlines while preserving all omitted values.
  it('REQ-017 persists deadline update and rejects identity conflicts', async () => {
    assertIsolatedDatabase();
    const future = new Date(Date.now() + 60000).toISOString();
    const original = await Term.findById(termId);
    expect(() => assertDeadlineOpen(original.advisingDeadline)).toThrow();
    const changed = await authenticated('patch', `/api/terms/${termId}`).send({
      advisingDeadline: future,
    });
    expect(changed.status).toBe(200);
    const stored = await Term.findById(termId);
    expect(stored.advisingDeadline.toISOString()).toBe(future);
    expect(stored.swapDeadline.toISOString()).toBe(original.swapDeadline.toISOString());
    expect(() => assertDeadlineOpen(stored.advisingDeadline)).not.toThrow();
    const invalid = await authenticated('patch', `/api/terms/${termId}`).send({
      academicYear: '2026/2028',
    });
    expect(invalid.status).toBe(400);
    expect((await Term.findById(termId)).academicYear).toBe('2026/2027');
    const other = await authenticated('post', '/api/terms').send(termPayload({ season: 'Spring' }));
    const conflict = await authenticated('patch', `/api/terms/${other.body.data.term._id}`).send({
      season: 'Winter',
    });
    expect(conflict.status).toBe(409);
    expect((await Term.findById(other.body.data.term._id)).season).toBe('Spring');
  });

  // Embedded slots persist together and serialize identifiers and calculated capacity.
  it('REQ-022 persists all four approved slot combinations with server assignments', async () => {
    assertIsolatedDatabase();
    const combinations = [
      ['lecture'],
      ['lecture', 'tutorial'],
      ['lecture', 'lab'],
      ['lecture', 'tutorial', 'lab'],
    ];
    for (const [index, types] of combinations.entries()) {
      const created = await authenticated('post', '/api/offerings').send(
        offeringPayload({
          term: termId,
          course: { code: `QA ${index}`, name: `QA fixture ${index}` },
          isPublished: index % 2 === 0,
          slots: types.map((type) => slotPayload(type)),
        }),
      );
      expect(created.status).toBe(201);
      const stored = await Offering.findById(created.body.data.offering._id);
      expect(stored.slots).toHaveLength(types.length);
      for (const slot of stored.slots) {
        expect(slot.assignedCount).toBe(0);
        expect(slot.remainingCapacity).toBe(80);
        expect(slot.createdAt).toBeInstanceOf(Date);
      }
      if (index === 3) offeringId = String(stored._id);
    }
    expect(await Offering.countDocuments()).toBe(4);
  });

  // Unique indexes arbitrate real simultaneous course/term insertion attempts.
  it('REQ-022 concurrent creation yields one offering and catalogue stub', async () => {
    assertIsolatedDatabase();
    const payload = offeringPayload({
      term: termId,
      course: { code: 'QA RACE', name: 'QA race course' },
    });
    const responses = await Promise.all([
      authenticated('post', '/api/offerings').send(payload),
      authenticated('post', '/api/offerings').send(payload),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const courses = await Course.find({ code: 'QA RACE' });
    expect(courses).toHaveLength(1);
    expect(await Offering.countDocuments({ course: courses[0]._id, term: termId })).toBe(1);
    const conflict = await authenticated('post', '/api/offerings').send({
      ...payload,
      course: { code: 'QA RACE', name: 'Wrong name' },
    });
    expect(conflict.status).toBe(409);
    expect((await Course.findById(courses[0]._id)).name).toBe('QA race course');
  });

  // Create/list/select operates against populated real data with current assignments.
  it('REQ-023 lists selected term, paginates, and selects full detail with capacity', async () => {
    assertIsolatedDatabase();
    await Offering.updateOne({ _id: offeringId }, { $set: { 'slots.0.assignedCount': 7 } });
    const list = await authenticated('get', `/api/offerings?term=${termId}&page=1&limit=2`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.meta).toEqual({ page: 1, limit: 2, total: 5, pages: 3 });
    expect(list.body.data.every((offering) => offering.term._id === termId)).toBe(true);
    const detail = await authenticated('get', `/api/offerings/${offeringId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.offering).toMatchObject({
      course: { code: 'QA 3', name: 'QA fixture 3' },
      term: { academicYear: '2026/2027', season: 'Winter' },
      isPublished: false,
    });
    expect(detail.body.data.offering.slots.map((slot) => slot.type)).toEqual([
      'lecture',
      'tutorial',
      'lab',
    ]);
    expect(detail.body.data.offering.slots[0]).toMatchObject({
      assignedCount: 7,
      remainingCapacity: 73,
    });
    const spring = await Term.findOne({ season: 'Spring' });
    const empty = await authenticated('get', `/api/offerings?term=${spring._id}`);
    expect(empty.body.data).toEqual([]);
    expect(empty.body.meta.total).toBe(0);
    const absent = await authenticated('get', '/api/offerings/64b000000000000000000099');
    expect(absent.status).toBe(404);
  });

  // Scheduling guards use stored publication state and exact selected term.
  it('REQ-022 guards stored publication and selected term', async () => {
    await expect(getPublishedOfferingForTerm(offeringId, termId)).rejects.toMatchObject({
      statusCode: 403,
    });
    const published = await Offering.findOne({ term: termId, isPublished: true });
    await expect(getPublishedOfferingForTerm(String(published._id), termId)).resolves.toMatchObject(
      { isPublished: true },
    );
    const spring = await Term.findOne({ season: 'Spring' });
    await expect(
      getPublishedOfferingForTerm(String(published._id), String(spring._id)),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
