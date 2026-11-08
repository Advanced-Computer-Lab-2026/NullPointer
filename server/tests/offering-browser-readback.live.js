import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import { getPublishedOfferingForTerm } from '../src/services/offering.service.js';

// Read independently persisted browser results; never mutate or remove database fixtures.
const fixturePath = new URL(
  '../../codex-agent-notes/test-logs/req022-browser-fixtures.json',
  import.meta.url,
);
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const checks = [];

// Record an independently successful database assertion group.
async function check(name, verify) {
  await verify();
  checks.push(name);
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  const desktop = await Offering.findOne({ course: fixture.courses[0].id, term: fixture.termId });
  const mobile = await Offering.findOne({ course: fixture.courses[1].id, term: fixture.termId });
  // The browser-created records must reference the selected catalogue identities and term.
  await check('desktop references, publication and teaching groups', async () => {
    assert.ok(desktop);
    assert.equal(String(desktop.term), fixture.termId);
    assert.equal(String(desktop.course), fixture.courses[0].id);
    assert.equal(desktop.isPublished, true);
    assert.deepEqual(
      desktop.slots.map((slot) => slot.type),
      ['lecture', 'tutorial', 'lab'],
    );
    assert.deepEqual(desktop.instructors, ['REQ022 Browser Instructor']);
  });
  // Compare values observed in the UI to independently loaded persisted capacities and times.
  await check('desktop times, rooms, assignments and remaining capacities', async () => {
    for (let index = 0; index < 3; index += 1) {
      const slot = desktop.slots[index];
      assert.equal(slot.day, 'Saturday');
      assert.equal(slot.groupNumber, 1);
      assert.equal(slot.room, `QA C${index + 1}`);
      assert.equal(slot.startTime, ['08:00', '10:00', '12:00'][index]);
      assert.equal(slot.endTime, ['10:00', '12:00', '14:00'][index]);
      assert.equal(slot.assignedCount, 0);
      assert.equal(slot.remainingCapacity, [30, 20, 20][index]);
    }
  });
  // Mobile submission must preserve the sole lab without inserting a lecture.
  await check('mobile lab-only unpublished offering', async () => {
    assert.ok(mobile);
    assert.equal(mobile.isPublished, false);
    assert.equal(mobile.slots.length, 1);
    assert.equal(mobile.slots[0].type, 'lab');
    assert.equal(mobile.slots[0].assignedCount, 0);
    assert.equal(mobile.slots[0].remainingCapacity, 20);
    assert.equal(mobile.slots[0].startTime, '08:00');
    assert.equal(mobile.slots[0].endTime, '10:00');
    assert.deepEqual(mobile.instructors, ['REQ022 Mobile Instructor']);
  });
  // Eligibility is explicit offering data rather than guessed from catalogue recommendations.
  await check('desktop and mobile eligibility persisted', async () => {
    assert.equal(desktop.eligibleGroups[0].major, 'CS');
    assert.equal(desktop.eligibleGroups[0].semester, 7);
    assert.equal(mobile.eligibleGroups[0].major, 'DMET');
    assert.equal(mobile.eligibleGroups[0].semester, 5);
  });
  // The linked term is the single source for academic year and season.
  await check('academic year and season resolve from the selected term', async () => {
    const term = await Term.findById(fixture.termId);
    assert.equal(term.academicYear, fixture.academicYear);
    assert.equal(term.season, fixture.season);
  });
  // Guard behavior must match each browser-selected publication status.
  await check('published and unpublished scheduling guard boundaries', async () => {
    assert.equal((await getPublishedOfferingForTerm(desktop._id, fixture.termId)).id, desktop.id);
    await assert.rejects(getPublishedOfferingForTerm(mobile._id, fixture.termId), {
      statusCode: 403,
    });
  });
  // Fresh manual fixture pairs remain unused for the user's first successful submissions.
  await check('catalogue records intact and manual fixtures still unused', async () => {
    for (const courseFixture of fixture.courses) {
      const course = await Course.findById(courseFixture.id);
      assert.equal(course.code, courseFixture.code);
      assert.equal(course.creditHours, 3);
      assert.equal(course.type, 'core');
    }
    // These catalogue dependencies were prepared without offering records for manual checks.
    const ids = fixture.courses.slice(2).map((course) => course.id);
    assert.equal(await Offering.countDocuments({ course: { $in: ids }, term: fixture.termId }), 0);
  });
  const result = {
    status: 'OK',
    checks: checks.length,
    cases: checks,
    runId: fixture.runId,
    offeringIds: [desktop.id, mobile.id],
    termId: fixture.termId,
  };
  await writeFile(
    new URL(
      '../../codex-agent-notes/test-logs/req022-browser-readback-results.json',
      import.meta.url,
    ),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Avoid exposing private database infrastructure in diagnostic output.
  console.error(
    JSON.stringify({
      status: 'X',
      errorName: error.name,
      errorCode: error.code,
      completedChecks: checks,
      assertion: error.code === 'ERR_ASSERTION' ? error.message : 'Database readback failed',
    }),
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
