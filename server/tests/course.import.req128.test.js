import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import * as constants from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database and no hard-coded tokens.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({
  default: { find: vi.fn(), startSession: vi.fn(), bulkWrite: vi.fn() },
}));

const { ROLES, SEASONS } = constants;
// The majors are read from the constants file, so no major name is typed in this test.
const [major, otherMajor] = constants.MAJORSCODE ?? constants.MAJORS;
const season = SEASONS[0];
const otherSeason = SEASONS[1];

const makeUser = (role, isActive = true) => ({ _id: '64b000000000000000000001', role, isActive });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);
const coordinator = makeUser(ROLES.COORDINATOR);

const COLUMNS = [
  'code',
  'name',
  'creditHours',
  'type',
  'majors',
  'recommendedSemesters',
  'offeringSeasons',
  'prerequisites',
  'lectureHours',
  'tutorialHours',
  'labHours',
];
const HEADER = COLUMNS.join(',');

// One CSV row. Every cell has a valid default; pass only the cells a test changes.
const defaults = {
  code: 'CSEN 9001',
  name: 'Imported Course',
  creditHours: '6',
  type: 'core',
  majors: major,
  recommendedSemesters: `${major}:3`,
  offeringSeasons: season,
  prerequisites: '',
  lectureHours: '2',
  tutorialHours: '1',
  labHours: '3',
};
const row = (cells = {}) => COLUMNS.map((column) => ({ ...defaults, ...cells })[column]).join(',');
const csv = (...lines) => [HEADER, ...lines].join('\n');

// POST /api/courses/import as the given user, with an optional file.
const send = (user, text, { filename = 'courses.csv', field = 'file' } = {}) => {
  const req = request(app).post('/api/courses/import');
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  if (text !== undefined)
    req.attach(field, Buffer.isBuffer(text) ? text : Buffer.from(text), filename);
  return req;
};

const existingCodes = (...codes) =>
  Course.find.mockReturnValue({
    select: vi.fn().mockResolvedValue(codes.map((code) => ({ code }))),
  });

let session;
// The operations that were sent to bulkWrite, as { filter, $set, upsert } for easy checks.
const operations = () =>
  Course.bulkWrite.mock.calls[0][0].map((op) => ({
    ...op.updateOne,
    $set: op.updateOne.update.$set,
  }));
const detailPaths = (res) => res.body.details.map((detail) => detail.path);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  existingCodes(); // nothing exists in the database by default
  session = { withTransaction: vi.fn(async (fn) => fn()), endSession: vi.fn() };
  Course.startSession.mockResolvedValue(session);
  Course.bulkWrite.mockResolvedValue({});
});

describe('REQ-128 - POST /api/courses/import (import courses from a CSV file)', () => {
  describe('access control', () => {
    it('1. rejects a request without authentication', async () => {
      const res = await send(null, csv(row()));
      expect(res.status).toBe(401);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('2. rejects a logged-in student', async () => {
      const res = await send(student, csv(row()));
      expect(res.status).toBe(403);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('3. rejects a coordinator', async () => {
      const res = await send(coordinator, csv(row()));
      expect(res.status).toBe(403);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('4. rejects a token that was logged out', async () => {
      RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
      const res = await send(admin, csv(row()));
      expect(res.status).toBe(401);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });
  });

  describe('the uploaded file', () => {
    it('5. rejects a request without a file', async () => {
      const res = await send(admin);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('"file"');
    });

    it('6. rejects a file that does not end in .csv', async () => {
      const res = await send(admin, csv(row()), { filename: 'courses.txt' });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('.csv');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('7. has no limit on the size of the file', async () => {
      const res = await send(admin, csv(row({ name: 'a'.repeat(6 * 1024 * 1024) })));
      expect(res.status).toBe(200);
      expect(Course.bulkWrite).toHaveBeenCalledTimes(1);
    });

    it('8. accepts any file name that ends in .csv, in any case', async () => {
      const res = await send(admin, csv(row()), { filename: 'My Courses (1).CSV' });
      expect(res.status).toBe(200);
    });

    it('9. rejects a file sent in the wrong form field', async () => {
      const res = await send(admin, csv(row()), { field: 'upload' });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('"file"');
    });
  });

  describe('reading the CSV', () => {
    it('10. names a missing required column', async () => {
      const text = HEADER.replace('creditHours,', '') + '\n' + row().replace(',6,', ',');
      const res = await send(admin, text);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('creditHours');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('11. names every missing required column in one error', async () => {
      const res = await send(admin, 'code,name\nCSEN 9001,Imported Course');
      expect(res.status).toBe(400);
      for (const column of [
        'creditHours',
        'type',
        'majors',
        'recommendedSemesters',
        'offeringSeasons',
        'prerequisites',
      ]) {
        expect(res.body.message).toContain(column);
      }
    });

    it('12. rejects a file with a header but no rows', async () => {
      const res = await send(admin, HEADER);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('no course rows');
    });

    it('13. rejects an empty file', async () => {
      const res = await send(admin, '');
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('14. has no limit on the number of course rows', async () => {
      const lines = Array.from({ length: 1001 }, (_, index) =>
        row({ code: `CSEN ${1000 + index}` }),
      );
      const res = await send(admin, csv(...lines));
      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1001);
      expect(Course.bulkWrite.mock.calls[0][0]).toHaveLength(1001);
    });

    it('15. answers 400 with the parser message and line for a row with the wrong number of columns', async () => {
      const res = await send(admin, csv(row(), 'CSEN 9002,Too Few Columns'));
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('line 3');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('16. reads a file that starts with a BOM', async () => {
      const res = await send(admin, '﻿' + csv(row()));
      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
    });

    it('17. matches header names without regard to case or spaces and ignores unknown columns', async () => {
      const text = ` CODE , Name ,CREDITHOURS,Type,Majors,RecommendedSemesters,OfferingSeasons, Prerequisites ,LectureHours,TutorialHours,LabHours,Notes\n${[
        'CSEN 9001',
        'Imported Course',
        '6',
        'core',
        major,
        `${major}:3`,
        season,
        '',
        '2',
        '1',
        '3',
        'a note',
      ].join(',')}`;
      const res = await send(admin, text);
      expect(res.status).toBe(200);
      expect(operations()[0].$set.name).toBe('Imported Course');
      expect(operations()[0].$set.notes).toBeUndefined();
    });

    it('18. skips blank lines and still reports the row number of the file line', async () => {
      const res = await send(
        admin,
        `${HEADER}\n\n${row()}\n\n${row({ code: 'CSEN 9002', type: 'invalid' })}\n`,
      );
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 5: type']);
    });
  });

  describe('reading the cells', () => {
    it('19. splits majors, seasons and prerequisites on "|"', async () => {
      existingCodes('CSEN 9100', 'CSEN 9101');
      const res = await send(
        admin,
        csv(
          row({
            majors: `${major}|${otherMajor}`,
            recommendedSemesters: `${major}:3|${otherMajor}:4`,
            offeringSeasons: `${season}|${otherSeason}`,
            prerequisites: 'CSEN 9100|CSEN 9101',
          }),
        ),
      );
      expect(res.status).toBe(200);
      const { $set } = operations()[0];
      expect($set.majors).toEqual([major, otherMajor]);
      expect($set.offeringSeasons).toEqual([season, otherSeason]);
      expect($set.prerequisites).toEqual(['CSEN 9100', 'CSEN 9101']);
    });

    it('20. reads MAJOR:number pairs into recommended semesters with numbers', async () => {
      const res = await send(
        admin,
        csv(
          row({
            majors: `${major}|${otherMajor}`,
            recommendedSemesters: `${major}:3|${otherMajor}:10`,
          }),
        ),
      );
      expect(res.status).toBe(200);
      expect(operations()[0].$set.recommendedSemesters).toEqual([
        { major, semester: 3 },
        { major: otherMajor, semester: 10 },
      ]);
    });

    it('21. reports a semester cell that is not MAJOR:number', async () => {
      const res = await send(admin, csv(row({ recommendedSemesters: `${major}3` })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: recommendedSemesters']);
      expect(res.body.details[0].message).toContain('MAJOR:number');
    });
  });

  describe('row validation (the same rules as creating a course)', () => {
    it('22. rejects an invalid type', async () => {
      const res = await send(admin, csv(row({ type: 'mandatory' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: type']);
    });

    it('23. rejects an invalid offering season', async () => {
      const res = await send(admin, csv(row({ offeringSeasons: 'Fall' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: offeringSeasons']);
    });

    it('24. rejects an invalid major', async () => {
      const res = await send(
        admin,
        csv(row({ majors: 'INVALID', recommendedSemesters: 'INVALID:3' })),
      );
      expect(res.status).toBe(400);
      expect(res.body.details.length).toBeGreaterThan(0);
      expect(detailPaths(res).every((path) => path.startsWith('row 2'))).toBe(true);
    });

    it('25. rejects credit hours that are not a number', async () => {
      const res = await send(admin, csv(row({ creditHours: 'abc' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: creditHours']);
    });

    it('26. rejects negative lecture hours', async () => {
      const res = await send(admin, csv(row({ lectureHours: '-1' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: lectureHours']);
    });

    it('27. rejects a bad code format', async () => {
      const res = await send(admin, csv(row({ code: 'CSEN102' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: code']);
    });

    it('28. rejects a recommended semester for a major that is not selected', async () => {
      const res = await send(admin, csv(row({ recommendedSemesters: `${otherMajor}:3` })));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.details)).toContain('selected majors');
    });

    it('29. rejects a selected major that has no recommended semester', async () => {
      const res = await send(admin, csv(row({ majors: `${major}|${otherMajor}` })));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.details)).toContain(
        'Every selected major needs a recommended semester',
      );
    });

    it('30. rejects the same code twice and says which row it repeats', async () => {
      const res = await send(admin, csv(row(), row({ name: 'Other' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 3: code']);
      expect(res.body.details[0].message).toContain('row 2');
    });
  });

  describe('prerequisites', () => {
    it('31. accepts a prerequisite that is in the database', async () => {
      existingCodes('CSEN 9100');
      const res = await send(admin, csv(row({ prerequisites: 'CSEN 9100' })));
      expect(res.status).toBe(200);
    });

    it('32. accepts a prerequisite that is a course in the same file', async () => {
      const res = await send(
        admin,
        csv(row({ code: 'CSEN 9002', prerequisites: 'CSEN 9001' }), row()),
      );
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(2);
    });

    it('33. rejects a prerequisite that exists nowhere and names it', async () => {
      const res = await send(admin, csv(row({ prerequisites: 'CSEN 9999' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: prerequisites']);
      expect(res.body.details[0].message).toContain('CSEN 9999');
    });

    it('34. rejects a course that is its own prerequisite', async () => {
      const res = await send(admin, csv(row({ prerequisites: 'CSEN 9001' })));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.details)).toContain('own prerequisite');
    });

    it('35. reads the database once for the whole file', async () => {
      existingCodes('CSEN 9100');
      await send(
        admin,
        csv(
          row({ prerequisites: 'CSEN 9100' }),
          row({ code: 'CSEN 9002', prerequisites: 'CSEN 9100' }),
        ),
      );
      expect(Course.find).toHaveBeenCalledTimes(1);
    });
  });

  describe('nothing is imported when a row is invalid', () => {
    it('36. never writes when any row is invalid', async () => {
      const res = await send(admin, csv(row(), row({ code: 'CSEN 9002', type: 'invalid' })));
      expect(res.status).toBe(400);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
      expect(Course.startSession).not.toHaveBeenCalled();
    });

    it('37. lists only the invalid rows when valid and invalid rows are mixed', async () => {
      const res = await send(
        admin,
        csv(row(), row({ code: 'CSEN 9002', type: 'invalid' }), row({ code: 'CSEN 9003' })),
      );
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Import failed: 1 invalid row(s), nothing was imported');
      expect(detailPaths(res)).toEqual(['row 3: type']);
    });

    it('38. reports the errors of all the rows, not only the first', async () => {
      const res = await send(
        admin,
        csv(
          row({ type: 'a' }),
          row({ code: 'CSEN 9002', creditHours: 'x' }),
          row({ code: 'CSEN 9003', name: '' }),
        ),
      );
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Import failed: 3 invalid row(s), nothing was imported');
      expect(detailPaths(res)).toEqual(['row 2: type', 'row 3: creditHours', 'row 4: name']);
    });

    it('39. lists every error, with no limit', async () => {
      const lines = Array.from({ length: 150 }, (_, index) =>
        row({ code: `CSEN ${1000 + index}`, type: 'invalid' }),
      );
      const res = await send(admin, csv(...lines));
      expect(res.status).toBe(400);
      expect(res.body.details).toHaveLength(150);
      expect(res.body.message).toBe('Import failed: 150 invalid row(s), nothing was imported');
    });
  });

  describe('writing the courses', () => {
    it('40. counts created and updated courses', async () => {
      existingCodes('CSEN 9002');
      const res = await send(admin, csv(row(), row({ code: 'CSEN 9002' })));
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({ created: 1, updated: 1, total: 2 });
    });

    it('41. upserts each course by its code', async () => {
      await send(admin, csv(row(), row({ code: 'CSEN 9002' })));
      const ops = Course.bulkWrite.mock.calls[0][0];
      expect(ops).toHaveLength(2);
      expect(ops[0].updateOne.filter).toEqual({ code: 'CSEN 9001' });
      expect(ops[0].updateOne.upsert).toBe(true);
      expect(ops[1].updateOne.filter).toEqual({ code: 'CSEN 9002' });
    });

    it('42. rejects blank hour cells because all hour columns are required', async () => {
      existingCodes('CSEN 9002');
      const res = await send(
        admin,
        csv(
          row({ code: 'CSEN 9001', lectureHours: '', tutorialHours: '', labHours: '' }),
          row({ code: 'CSEN 9002', lectureHours: '', tutorialHours: '', labHours: '' }),
        ),
      );
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toContain('row 2: lectureHours');
      expect(detailPaths(res)).toContain('row 2: tutorialHours');
      expect(detailPaths(res)).toContain('row 2: labHours');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('43. sets the hours given in the file', async () => {
      await send(admin, csv(row({ lectureHours: '3', tutorialHours: '2', labHours: '1' })));
      expect(operations()[0].$set).toMatchObject({
        lectureHours: 3,
        tutorialHours: 2,
        labHours: 1,
      });
    });

    it('44. rejects a file without a prerequisites column and names it', async () => {
      const withoutPrerequisites = row()
        .split(',')
        .filter((_, index) => COLUMNS[index] !== 'prerequisites')
        .join(',');
      const header = COLUMNS.filter((column) => column !== 'prerequisites').join(',');
      const res = await send(admin, `${header}\n${withoutPrerequisites}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('prerequisites');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('45. a blank prerequisites cell clears the prerequisites of an existing course', async () => {
      existingCodes('CSEN 9001');
      await send(admin, csv(row({ prerequisites: '' })));
      expect(operations()[0].$set.prerequisites).toEqual([]);
    });

    it('46. writes every course in one bulkWrite inside one transaction', async () => {
      await send(admin, csv(row(), row({ code: 'CSEN 9002' })));
      expect(Course.startSession).toHaveBeenCalledTimes(1);
      expect(session.withTransaction).toHaveBeenCalledTimes(1);
      expect(Course.bulkWrite).toHaveBeenCalledTimes(1);
      expect(Course.bulkWrite.mock.calls[0][1]).toEqual({ session });
      expect(session.endSession).toHaveBeenCalledTimes(1);
    });

    it('47. answers 500 and still ends the session when the write fails', async () => {
      Course.bulkWrite.mockRejectedValue(new Error('db down'));
      const res = await send(admin, csv(row()));
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(session.endSession).toHaveBeenCalledTimes(1);
    });

    it('48. answers 500 when the transaction cannot start', async () => {
      Course.startSession.mockRejectedValue(new Error('no sessions'));
      const res = await send(admin, csv(row()));
      expect(res.status).toBe(500);
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });
  });

  describe('codes are compared without regard to case', () => {
    it('49. looks codes up with a case-insensitive collation', async () => {
      await send(admin, csv(row()));
      expect(Course.find.mock.calls[0][2]).toEqual({ collation: { locale: 'en', strength: 2 } });
    });

    it('50. treats the same code in two cases as a duplicate in the file', async () => {
      const res = await send(admin, csv(row(), row({ code: 'csen 9001' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 3: code']);
      expect(res.body.details[0].message).toContain('row 2');
    });

    it('51. updates an existing course whose code is written in another case, under its stored code', async () => {
      existingCodes('CSEN 9001');
      const res = await send(admin, csv(row({ code: 'csen 9001' })));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ created: 0, updated: 1, total: 1 });
      expect(Course.bulkWrite.mock.calls[0][0][0].updateOne.filter).toEqual({ code: 'CSEN 9001' });
    });

    it('52. creates a new course under the code as typed', async () => {
      const res = await send(admin, csv(row({ code: 'CHEMp 9001' })));
      expect(res.status).toBe(200);
      expect(res.body.data.created).toBe(1);
      expect(Course.bulkWrite.mock.calls[0][0][0].updateOne.filter).toEqual({ code: 'CHEMp 9001' });
    });

    it('53. saves a prerequisite typed in another case under its stored spelling', async () => {
      existingCodes('CSEN 9100');
      const res = await send(admin, csv(row({ prerequisites: 'csen 9100' })));
      expect(res.status).toBe(200);
      expect(operations()[0].$set.prerequisites).toEqual(['CSEN 9100']);
    });

    it('54. accepts a prerequisite that is a course of the same file written in another case', async () => {
      const res = await send(
        admin,
        csv(row({ code: 'CSEN 9002', prerequisites: 'csen 9001' }), row()),
      );
      expect(res.status).toBe(200);
      expect(operations()[0].$set.prerequisites).toEqual(['CSEN 9001']);
    });

    it('55. rejects a course that is its own prerequisite written in another case', async () => {
      const res = await send(admin, csv(row({ prerequisites: 'csen 9001' })));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.details)).toContain('own prerequisite');
    });
  });

  describe('empty rows are skipped', () => {
    // What a spreadsheet saves for an empty row: only commas.
    const emptyRow = COLUMNS.map(() => '').join(',');

    it('56. skips a row of only commas between two courses', async () => {
      const res = await send(admin, csv(row(), emptyRow, row({ code: 'CSEN 9002' })));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ created: 2, updated: 0, total: 2 });
      expect(Course.bulkWrite.mock.calls[0][0]).toHaveLength(2);
    });

    it('57. keeps the row numbers of the rows after an empty row', async () => {
      const res = await send(
        admin,
        csv(row(), emptyRow, row({ code: 'CSEN 9002', type: 'invalid' })),
      );
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 4: type']);
    });

    it('58. skips a row that has only spaces in its cells', async () => {
      const res = await send(admin, csv(row(), COLUMNS.map(() => '  ').join(',')));
      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
    });

    it('59. skips empty rows at the end of the file', async () => {
      const res = await send(admin, `${csv(row())}\n${emptyRow}\n${emptyRow}\n`);
      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
    });

    it('60. rejects a file whose rows are all empty', async () => {
      const res = await send(admin, csv(emptyRow, emptyRow));
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('no course rows');
      expect(Course.bulkWrite).not.toHaveBeenCalled();
    });

    it('61. still checks a row that has at least one cell filled in', async () => {
      const onlyCode = COLUMNS.map((column) => (column === 'code' ? 'CSEN 9001' : '')).join(',');
      const res = await send(admin, csv(onlyCode));
      expect(res.status).toBe(400);
      expect(res.body.details.length).toBeGreaterThan(1);
      expect(detailPaths(res).every((path) => path.startsWith('row 2'))).toBe(true);
    });
  });

  describe('credit hours are at least 1', () => {
    it('62. rejects a row with credit hours of 0', async () => {
      const res = await send(admin, csv(row({ creditHours: '0' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: creditHours']);
    });

    it('63. rejects a negative number of credit hours', async () => {
      const res = await send(admin, csv(row({ creditHours: '-8' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toEqual(['row 2: creditHours']);
    });

    it('64. accepts credit hours of exactly 1', async () => {
      const res = await send(
        admin,
        csv(row({ creditHours: '1', lectureHours: '1', tutorialHours: '0', labHours: '0' })),
      );
      expect(res.status).toBe(200);
      expect(operations()[0].$set.creditHours).toBe(1);
    });
  });

  describe('error paths have no list positions', () => {
    it('65. names the field without ".0" for an invalid major', async () => {
      const res = await send(
        admin,
        csv(row({ majors: 'INVALID', recommendedSemesters: `${major}:3` })),
      );
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toContain('row 2: majors');
      expect(detailPaths(res).some((path) => /\.\d+/.test(path))).toBe(false);
    });

    it('66. names the field without ".0" for an invalid prerequisite code', async () => {
      const res = await send(admin, csv(row({ prerequisites: 'bad' })));
      expect(res.status).toBe(400);
      expect(new Set(detailPaths(res))).toEqual(new Set(['row 2: prerequisites']));
    });

    it('67. names the field without a position for a semester that is out of range', async () => {
      const res = await send(admin, csv(row({ recommendedSemesters: `${major}:11` })));
      expect(res.status).toBe(400);
      expect(detailPaths(res).some((path) => /\.\d+/.test(path))).toBe(false);
      expect(detailPaths(res)[0]).toMatch(/^row 2: recommendedSemesters/);
    });

    it('68. leaves the list position out of the message of an invalid season', async () => {
      const res = await send(admin, csv(row({ offeringSeasons: 'Fall' })));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([
        {
          path: 'row 2: offeringSeasons',
          message: 'offeringSeasons must be one of [Winter, Spring, Summer]',
        },
      ]);
    });

    it('69. leaves the list position out of the message of an invalid major in the semesters', async () => {
      const res = await send(admin, csv(row({ recommendedSemesters: 'XXXX:3' })));
      expect(res.status).toBe(400);
      const messages = res.body.details.map((detail) => detail.message);
      expect(
        messages.some((message) => message.startsWith('recommendedSemesters.major must be one of')),
      ).toBe(true);
      expect(messages.some((message) => /\[\d+\]/.test(message))).toBe(false);
    });

    it('70. leaves the list position out of every message, for every field', async () => {
      const res = await send(
        admin,
        csv(
          row({
            majors: 'XXXX',
            offeringSeasons: 'Fall',
            prerequisites: 'bad',
            recommendedSemesters: 'XXXX:3',
          }),
        ),
      );
      expect(res.status).toBe(400);
      const everything = JSON.stringify(res.body.details);
      expect(everything).not.toMatch(/\[\d+\]/);
      expect(everything).not.toMatch(/\.\d+/);
    });
  });

  describe('values are matched ignoring case and saved with the official spelling', () => {
    it('71. saves seasons written in lower case, upper case or mixed case as Winter, Spring and Summer', async () => {
      await send(admin, csv(row({ offeringSeasons: 'winter|SPRING|sUmMeR' })));
      expect(operations()[0].$set.offeringSeasons).toEqual(['Winter', 'Spring', 'Summer']);
    });

    it('72. saves majors written in small letters as the official majors', async () => {
      await send(
        admin,
        csv(
          row({
            majors: `${major.toLowerCase()}|${otherMajor.toLowerCase()}`,
            recommendedSemesters: `${major}:3|${otherMajor}:4`,
          }),
        ),
      );
      expect(operations()[0].$set.majors).toEqual([major, otherMajor]);
    });

    it('73. saves the majors of the recommended semesters with the official spelling', async () => {
      await send(
        admin,
        csv(
          row({
            majors: `${major}|${otherMajor}`,
            recommendedSemesters: `${major.toLowerCase()}:3|${otherMajor.toLowerCase()}:4`,
          }),
        ),
      );
      expect(operations()[0].$set.recommendedSemesters).toEqual([
        { major, semester: 3 },
        { major: otherMajor, semester: 4 },
      ]);
    });

    it('74. saves a type written in capital letters as the official type', async () => {
      await send(admin, csv(row({ type: 'CORE' })));
      expect(operations()[0].$set.type).toBe('core');
    });

    it('75. accepts the official spelling as before', async () => {
      const res = await send(
        admin,
        csv(row({ type: 'huma', offeringSeasons: `${season}|${otherSeason}` })),
      );
      expect(res.status).toBe(200);
      expect(operations()[0].$set.offeringSeasons).toEqual([season, otherSeason]);
    });

    it('76. still rejects a value that is not an official one, in any case', async () => {
      const res = await send(
        admin,
        csv(row({ offeringSeasons: 'autumn', type: 'mandatory', majors: 'xxxx' })),
      );
      expect(res.status).toBe(400);
      const paths = new Set(detailPaths(res));
      expect(paths.has('row 2: offeringSeasons')).toBe(true);
      expect(paths.has('row 2: type')).toBe(true);
      expect(paths.has('row 2: majors')).toBe(true);
    });

    it('77. still counts the same season written twice in different cases as a repeat', async () => {
      const res = await send(admin, csv(row({ offeringSeasons: 'winter|WINTER' })));
      expect(res.status).toBe(400);
      expect(detailPaths(res)).toContain('row 2: offeringSeasons');
    });
  });
});
