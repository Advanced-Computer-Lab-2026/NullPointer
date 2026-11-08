import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';
import { getPublishedOfferingForTerm } from '../src/services/offering.service.js';

const checks = [];
let phase = 'connect';

// Record verified real-HTTP/read-only assertions without exposing credentials or user records.
function check(name, assertion) {
  assertion();
  checks.push(name);
}

try {
  // Disable automatic collection/index creation so this harness performs reads only.
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 15000,
    autoIndex: false,
    autoCreate: false,
  });
  phase = 'fixtures';
  const admin = await User.findOne({ role: 'administrator', isActive: true });
  assert.ok(admin, 'Existing active administrator required');
  const token = signToken(admin);
  const terms = await Term.find().sort({ _id: 1 });
  assert.ok(terms.length, 'Existing academic terms required');
  const before = await Offering.collection.find().sort({ _id: 1 }).toArray();
  assert.ok(before.length, 'Existing offerings required');
  phase = 'reads';
  // Traverse the genuine authentication, controllers, population and MongoDB queries.
  const get = (url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
  const denied = await request(app).get(`/api/offerings?term=${terms[0]._id}`);
  check('Anonymous offering read is rejected', () => assert.equal(denied.status, 401));
  const invalid = await get('/api/offerings?term=invalid');
  check('Invalid term identifier is rejected', () => assert.equal(invalid.status, 400));
  let details = 0;
  let emptyTerms = 0;
  let published = 0;
  let unpublished = 0;
  const slotTypes = new Set();
  for (const term of terms) {
    const expected = before.filter((record) => String(record.term) === String(term._id));
    const seen = [];
    let page = 1;
    let pages;
    do {
      const response = await get(`/api/offerings?term=${term._id}&page=${page}&limit=2`);
      assert.equal(response.status, 200);
      assert.equal(response.body.meta.total, expected.length);
      pages = response.body.meta.pages;
      for (const item of response.body.data) {
        assert.equal(item.term._id, String(term._id));
        assert.ok(item.course?.code);
        seen.push(item._id);
        const detail = await get(`/api/offerings/${item._id}`);
        assert.equal(detail.status, 200);
        const record = detail.body.data.offering;
        assert.deepEqual(record, item);
        const stored = expected.find((raw) => String(raw._id) === item._id);
        assert.equal(record.slots.length, stored.slots.length);
        for (const slot of record.slots) {
          slotTypes.add(slot.type);
          assert.equal(slot.remainingCapacity, slot.maxCapacity - slot.assignedCount);
          assert.ok(slot.day && slot.startTime && slot.endTime && slot.room);
          assert.ok(slot.groupNumber > 0);
        }
        if (record.isPublished) {
          published++;
          assert.ok(await getPublishedOfferingForTerm(record._id, term._id));
        } else {
          unpublished++;
          await assert.rejects(getPublishedOfferingForTerm(record._id, term._id), {
            statusCode: 403,
          });
        }
        details++;
      }
      page++;
    } while (page <= pages);
    assert.deepEqual(seen.sort(), expected.map((record) => String(record._id)).sort());
    if (!expected.length) emptyTerms++;
  }
  check('Every term paginates to exactly its stored offerings', () =>
    assert.equal(details, before.length),
  );
  check('Every detail matches its populated list entry and every stored slot', () =>
    assert.ok(details > 0),
  );
  check('Every remaining capacity equals maximum minus assigned', () =>
    assert.ok(slotTypes.size > 0),
  );
  check('Publication guard accepts published and rejects unpublished', () =>
    assert.ok(published && unpublished),
  );
  const missing = new mongoose.Types.ObjectId();
  const notFound = await get(`/api/offerings/${missing}`);
  check('Unknown offering returns 404', () => assert.equal(notFound.status, 404));
  const after = await Offering.collection.find().sort({ _id: 1 }).toArray();
  check('All persisted offering records remain unchanged after reads', () =>
    assert.deepEqual(after, before),
  );
  const summary = {
    status: 'OK',
    checks,
    details,
    terms: terms.length,
    emptyTerms,
    published,
    unpublished,
    slotTypes: [...slotTypes],
    writes: 0,
  };
  await writeFile(
    '../codex-agent-notes/test-logs/req23-live-results.json',
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary));
} catch (error) {
  // Print only bounded safe diagnostics; never expose connection strings or tokens.
  console.error(JSON.stringify({ status: 'X', phase, error: error.code || error.name, checks }));
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
