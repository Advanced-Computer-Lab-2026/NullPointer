import { parse } from 'csv-parse/sync';
import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey, findCoursesByCodes } from '../utils/courseCode.js';
import { createCourseSchema } from '../middleware/courseimport.js';
import { COURSE_TYPES, MAJORSCODE, SEASONS } from '../config/constants.js';

// REQ-128: import many courses from one CSV file. Every row is checked first; if ANY row is invalid nothing is written.

const REQUIRED_COLUMNS = [
  'code',
  'name',
  'creditHours',
  'lectureHours',
  'tutorialHours',
  'labHours',
  'type',
  'majors',
  'recommendedSemesters',
  'offeringSeasons',
  'prerequisites',
];
const OPTIONAL_COLUMNS = [];
const HOUR_FIELDS = ['lectureHours', 'tutorialHours', 'labHours'];
// Header names are matched without regard to case or surrounding spaces.
const COLUMN_BY_LOWERCASE = new Map(
  [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS].map((name) => [name.toLowerCase(), name]),
);

// Reads the file. A file that cannot be parsed, has no header, misses a required column or has too many rows is a 400.
function readCsv(buffer) {
  let header = null;
  let records;
  try {
    records = parse(buffer, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      info: true, // info.lines is the line of the record in the file, which is its spreadsheet row number
      columns: (names) => {
        header = names.map((name) => COLUMN_BY_LOWERCASE.get(String(name).trim().toLowerCase()));
        return header.map((name) => name ?? false); // unknown columns are ignored
      },
    });
  } catch (error) {
    throw ApiError.badRequest(`The CSV file could not be read: ${error.message}`);
  }

  if (!header) throw ApiError.badRequest('The CSV file is empty');
  const missing = REQUIRED_COLUMNS.filter((name) => !header.includes(name));
  if (missing.length)
    throw ApiError.badRequest(
      `The CSV file is missing the required column(s): ${missing.join(', ')}`,
    );

  // A row whose cells are all blank (a spreadsheet's empty row is saved as ",,,,,") is skipped, not reported as an error.
  // The row numbers of the other rows do not change.
  const rows = records
    .filter(({ record }) =>
      Object.values(record).some((value) => String(value ?? '').trim() !== ''),
    )
    .map(({ info, record }) => ({ row: info.lines, record }));
  if (!rows.length) throw ApiError.badRequest('The CSV file has a header but no course rows');

  return rows;
}

const cell = (record, name) => String(record[name] ?? '').trim();
const blankToUndefined = (text) => (text === '' ? undefined : text);
// "CSEN|DMET" -> ['CSEN', 'DMET']; a blank cell is "not given".
const splitList = (text) =>
  text === ''
    ? undefined
    : text
        .split('|')
        .map((part) => part.trim())
        .filter(Boolean);

// Enum values may be written in any case in the file: "winter" -> "Winter", "csen" -> "CSEN", "Core" -> "core".
// The value is saved as the official spelling. A value that matches nothing is left as it is, for the rules to reject.
const toEnumValue = (value, allowed) =>
  allowed.find((option) => option.toLowerCase() === String(value).trim().toLowerCase()) ?? value;

// "CSEN:1|DMET:2" -> [{ major: 'CSEN', semester: '1' }, { major: 'DMET', semester: '2' }]
function parseSemesters(text) {
  if (text === '') return { entries: undefined };
  const entries = [];
  for (const part of splitList(text)) {
    const [major, semester, ...extra] = part.split(':').map((piece) => piece.trim());
    if (!major || !semester || extra.length) {
      return { error: `"${part}" must look like MAJOR:number, for example CSEN:1|DMET:2` };
    }
    entries.push({ major: toEnumValue(major, MAJORSCODE), semester });
  }
  return { entries };
}

// The raw course of one CSV row, ready for the same Joi schema that create uses (which also converts the numbers).
function toRawCourse(record) {
  const semesters = parseSemesters(cell(record, 'recommendedSemesters'));
  const raw = {
    code: cell(record, 'code'),
    name: blankToUndefined(cell(record, 'name')),
    creditHours: blankToUndefined(cell(record, 'creditHours')),
    type: toEnumValue(cell(record, 'type'), COURSE_TYPES) || undefined,
    majors: splitList(cell(record, 'majors'))?.map((major) => toEnumValue(major, MAJORSCODE)),
    recommendedSemesters: semesters.entries,
    offeringSeasons: splitList(cell(record, 'offeringSeasons'))?.map((season) =>
      toEnumValue(season, SEASONS),
    ),
    prerequisites: splitList(cell(record, 'prerequisites')) ?? [], // the column is required, its cell may be blank
  };
  for (const field of HOUR_FIELDS) raw[field] = blankToUndefined(cell(record, field));
  return { raw, semesterError: semesters.error };
}

const errorAt = (row, field, message) => ({
  row,
  path: field ? `row ${row}: ${field}` : `row ${row}`,
  message,
});

// Runs every row through the create rules and collects ALL the problems (it never stops at the first one).
async function checkRows(rows) {
  const errors = [];
  const checked = []; // { row, raw, value } for every row, valid or not
  const firstRowOfCode = new Map();

  for (const { row, record } of rows) {
    const { raw, semesterError } = toRawCourse(record);
    const { error, value } = createCourseSchema.validate(raw, {
      abortEarly: false,
      stripUnknown: true,
    });
    checked.push({ row, raw, value });

    if (semesterError) errors.push(errorAt(row, 'recommendedSemesters', semesterError));
    for (const detail of error?.details ?? []) {
      // A semester cell that could not be read is already reported, so its follow-up complaints are left out.
      const aboutSemesters =
        detail.path[0] === 'recommendedSemesters' || /recommended semester/.test(detail.message);
      if (semesterError && aboutSemesters) continue;
      // The position inside a list ("majors.0", "prerequisites.1") is left out: the field name is what matters.
      const field = detail.path.filter((part) => typeof part !== 'number').join('.');
      // Quotes and list positions are left out of the message: "offeringSeasons[0] must be..." -> "offeringSeasons must be...".
      errors.push(errorAt(row, field, detail.message.replace(/['"]/g, '').replace(/\[\d+\]/g, '')));
    }

    // Codes are compared without regard to case: "csen 100" repeats "CSEN 100".
    if (raw.code) {
      const first = firstRowOfCode.get(codeKey(raw.code));
      if (first)
        errors.push(
          errorAt(row, 'code', `Duplicate code ${raw.code}: it is already in row ${first.row}`),
        );
      else firstRowOfCode.set(codeKey(raw.code), { row, code: raw.code });
    }
  }

  // One database read for everything: the codes of the file (to tell new from existing) and every prerequisite.
  const wanted = new Set([...firstRowOfCode.values()].map(({ code }) => code));
  for (const { raw } of checked)
    for (const prerequisite of raw.prerequisites ?? []) wanted.add(prerequisite);
  const found = await findCoursesByCodes([...wanted]);
  const stored = new Map(found.map((course) => [codeKey(course.code), course.code])); // codes already in the database
  // The spelling a course is known by: the database's, or the file's for a course that is new.
  const canonical = (code) => stored.get(codeKey(code)) ?? firstRowOfCode.get(codeKey(code))?.code;

  for (const { row, raw } of checked) {
    const missing = (raw.prerequisites ?? []).filter((code) => canonical(code) === undefined);
    if (missing.length)
      errors.push(
        errorAt(row, 'prerequisites', `Prerequisite course(s) not found: ${missing.join(', ')}`),
      );
  }

  errors.sort((a, b) => a.row - b.row);
  return { errors, checked, stored, canonical };
}

// Imports the courses of an uploaded CSV file. New codes are created, existing codes are updated, all in one transaction.
export async function importCourses(file) {
  if (!file) throw ApiError.badRequest('Send a .csv file in the form field named "file"');

  const rows = readCsv(file.buffer);
  const { errors, checked, stored, canonical } = await checkRows(rows);

  if (errors.length) {
    const invalidRows = new Set(errors.map((error) => error.row)).size;
    const details = errors.map(({ path, message }) => ({ path, message })); // every problem is listed, none is left out
    throw ApiError.badRequest(
      `Import failed: ${invalidRows} invalid row(s), nothing was imported`,
      details,
    );
  }

  let created = 0;
  const operations = checked.map(({ raw, value }) => {
    // An existing course is found whatever the case of the code in the file, and it keeps the code it is stored under.
    const isNew = !stored.has(codeKey(value.code));
    const code = isNew ? value.code : stored.get(codeKey(value.code));
    if (isNew) created += 1;
    // Only what the row provides is written: a blank hours cell leaves an existing course's hours alone.
    // A blank prerequisites cell clears the prerequisites, because that column is required.
    const fields = {
      name: value.name,
      creditHours: value.creditHours,
      type: value.type,
      majors: value.majors,
      recommendedSemesters: value.recommendedSemesters,
      offeringSeasons: value.offeringSeasons,
      prerequisites: [...new Set(value.prerequisites.map(canonical))], // stored spelling, no repeats
    };
    for (const field of HOUR_FIELDS)
      if (isNew || raw[field] !== undefined) fields[field] = value[field];
    return { updateOne: { filter: { code }, update: { $set: fields }, upsert: true } };
  });

  // Every course is written in one transaction: a failure undoes the whole import.
  const session = await Course.startSession();
  try {
    await session.withTransaction(async () => {
      await Course.bulkWrite(operations, { session });
    });
  } finally {
    await session.endSession();
  }

  return { created, updated: checked.length - created, total: checked.length };
}
