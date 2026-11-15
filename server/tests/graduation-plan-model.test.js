import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { GRADUATION_PLAN_STATUS_VALUES } from '../src/config/constants.js';

// REQ-103 to 106: the rules of the GraduationPlan model itself. No database: only the schema is checked.

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));

const validPlan = () => ({
  student: id(1),
  advisor: id(2),
  terms: [{ order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 }],
});

const errorsOf = (data) => Object.keys(new GraduationPlan(data).validateSync()?.errors ?? {});

describe('the GraduationPlan schema', () => {
  it('accepts a valid plan and starts it as a draft with no exit exam, no history and no decision', () => {
    const plan = new GraduationPlan(validPlan());

    expect(plan.validateSync()).toBeUndefined();
    expect(plan.status).toBe('draft');
    expect(plan.exitExamRequest).toBeNull();
    expect(plan.history).toEqual([]);
    expect(plan.submittedAt).toBeNull();
    expect(plan.decidedBy).toBeNull();
    expect(plan.decidedAt).toBeNull();
    expect(plan.responseNote).toBe('');
  });

  it('accepts a plan with no terms: an empty draft', () => {
    expect(errorsOf({ ...validPlan(), terms: [] })).toEqual([]);
    expect(new GraduationPlan({ student: id(1), advisor: id(2) }).terms).toHaveLength(0);
  });

  it('needs a student and an advisor', () => {
    expect(errorsOf({ ...validPlan(), student: undefined })).toContain('student');
    expect(errorsOf({ ...validPlan(), advisor: undefined })).toContain('advisor');
  });

  it('accepts only the plan statuses it knows', () => {
    for (const status of GRADUATION_PLAN_STATUS_VALUES) {
      expect(errorsOf({ ...validPlan(), status })).toEqual([]);
    }
    expect(errorsOf({ ...validPlan(), status: 'archived' })).toContain('status');
  });

  describe('a term', () => {
    const withTerm = (over) => ({
      ...validPlan(),
      terms: [{ ...validPlan().terms[0], ...over }],
    });

    it('needs its order, season, semester and credit hours', () => {
      for (const field of ['order', 'season', 'semester', 'creditHours']) {
        expect(errorsOf(withTerm({ [field]: undefined }))).toContain(`terms.0.${field}`);
      }
    });

    it('has a season that is Winter, Spring or Summer', () => {
      for (const season of ['Winter', 'Spring', 'Summer']) {
        expect(errorsOf(withTerm({ season }))).toEqual([]);
      }
      expect(errorsOf(withTerm({ season: 'Autumn' }))).toContain('terms.0.season');
    });

    it('has a semester of at least 1 and no upper limit: a student may go past semester 10', () => {
      expect(errorsOf(withTerm({ semester: 1 }))).toEqual([]);
      expect(errorsOf(withTerm({ semester: 10 }))).toEqual([]);
      expect(errorsOf(withTerm({ semester: 11 }))).toEqual([]);
      expect(errorsOf(withTerm({ semester: 13 }))).toEqual([]);
      expect(errorsOf(withTerm({ semester: 0 }))).toContain('terms.0.semester');
    });

    it('has an order of at least 1 and credit hours of at least 0', () => {
      expect(errorsOf(withTerm({ order: 0 }))).toContain('terms.0.order');
      expect(errorsOf(withTerm({ creditHours: -1 }))).toContain('terms.0.creditHours');
      expect(errorsOf(withTerm({ creditHours: 0 }))).toEqual([]);
    });

    it('may have no courses: the list starts empty', () => {
      const plan = new GraduationPlan(withTerm({ courseCodes: undefined }));
      expect(plan.terms[0].courseCodes).toEqual([]);
    });

    it('has no _id of its own', () => {
      expect(new GraduationPlan(validPlan()).terms[0]._id).toBeUndefined();
    });
  });

  describe('a history entry', () => {
    const withEntry = (entry) => ({ ...validPlan(), history: [entry] });
    const entry = { status: 'draft', at: new Date() };

    it('needs a status and a date', () => {
      expect(errorsOf(withEntry(entry))).toEqual([]);
      expect(errorsOf(withEntry({ ...entry, status: undefined }))).toContain('history.0.status');
      expect(errorsOf(withEntry({ ...entry, at: undefined }))).toContain('history.0.at');
    });

    it('has a status that is a plan status, an empty note by default and no author by default', () => {
      expect(errorsOf(withEntry({ ...entry, status: 'archived' }))).toContain('history.0.status');
      const saved = new GraduationPlan(withEntry(entry)).history[0];
      expect(saved.note).toBe('');
      expect(saved.by).toBeNull();
    });
  });

  it('allows only one draft for each student and advisor: a partial unique index on drafts', () => {
    const index = GraduationPlan.schema
      .indexes()
      .find(([, options]) => options.partialFilterExpression?.status === 'draft');

    expect(index).toBeDefined();
    const [fields, options] = index;
    expect(fields).toEqual({ student: 1, advisor: 1 });
    expect(options.unique).toBe(true);
  });

  it('allows only one submitted plan for each advisor and student: a partial unique index on submitted plans', () => {
    const index = GraduationPlan.schema
      .indexes()
      .find(([, options]) => options.partialFilterExpression?.status === 'submitted');

    expect(index).toBeDefined();
    const [fields, options] = index;
    expect(fields).toEqual({ advisor: 1, student: 1 });
    expect(options.unique).toBe(true);
  });

  it('allows only one accepted plan for each student, from any advisor: a partial unique index (REQ-113)', () => {
    const index = GraduationPlan.schema
      .indexes()
      .find(([, options]) => options.partialFilterExpression?.status === 'accepted');

    expect(index).toBeDefined();
    const [fields, options] = index;
    expect(fields).toEqual({ student: 1 });
    expect(options.unique).toBe(true);
  });
});

describe('ExitExamRequest indexes', () => {
  it('allows only one approved exit exam for each student, from any advisor: a partial unique index (REQ-109)', () => {
    const index = ExitExamRequest.schema
      .indexes()
      .find(([, options]) => options.partialFilterExpression?.status === 'approved');

    expect(index).toBeDefined();
    const [fields, options] = index;
    expect(fields).toEqual({ student: 1 });
    expect(options.unique).toBe(true);
  });
});
