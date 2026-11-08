import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import { hashPassword } from '../src/utils/password.js';

// Create only synthetic QA dependencies; retain every record and never alter existing catalogue data.
const runId = 'req022-browser-' + Date.now();
try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  await Promise.all([User.init(), Course.init()]);
  const passwordHash = await hashPassword('REQ022BrowserQA2026!');
  const admin = await User.create({
    email: runId + '@guc.edu.eg',
    fullName: 'REQ022 Browser QA',
    role: 'administrator',
    passwordHash,
  });
  const advisor = await User.create({
    email: runId + '-advisor@guc.edu.eg',
    fullName: 'REQ022 Advisor QA',
    role: 'advisor',
    passwordHash,
  });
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
  const fixtures = {
    runId,
    adminEmail: admin.email,
    advisorEmail: advisor.email,
    adminId: String(admin._id),
    advisorId: String(advisor._id),
    termId: String(term._id),
    academicYear: term.academicYear,
    season: term.season,
    courses: [],
  };
  const names = [
    'desktop-all-types',
    'mobile-lab-only',
    'manual-all-types',
    'manual-lab-only',
    'manual-lecture-only',
  ];
  for (const name of names) {
    // Produce an upstream-valid code while keeping synthetic metadata separate from workbook facts.
    const code =
      'QA' +
      Array.from(randomBytes(18), (value) => String.fromCharCode(65 + (value % 26))).join('') +
      ' 102';
    const labOnly = name.includes('lab-only');
    const course = await Course.create({
      code,
      name: 'REQ022 QA ' + name,
      creditHours: 3,
      type: 'core',
      lectureHours: labOnly ? 0 : 2,
      tutorialHours: labOnly ? 0 : 2,
      labHours: labOnly ? 4 : 2,
      majors: ['CSEN', 'DMET'],
      recommendedSemesters: [
        { major: 'CSEN', semester: 7 },
        { major: 'DMET', semester: 5 },
      ],
      offeringSeasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
    fixtures.courses.push({ purpose: name, id: String(course._id), code });
  }
  await writeFile(
    new URL('../../codex-agent-notes/test-logs/req022-browser-fixtures.json', import.meta.url),
    JSON.stringify(fixtures, null, 2),
  );
  // Bind the actual merged Express application used by the Vite proxy.
  const server = app.listen(5000, '127.0.0.1', () =>
    console.log(JSON.stringify({ ready: true, pid: process.pid, fixtures })),
  );
  // Release only our listener and database connection; preserve all fixtures.
  async function shutdown() {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  // Connection diagnostics may contain private infrastructure; emit safe failure metadata only.
  console.error(
    JSON.stringify({ ready: false, runId, errorName: error.name, errorCode: error.code }),
  );
  await mongoose.disconnect();
  process.exitCode = 1;
}
