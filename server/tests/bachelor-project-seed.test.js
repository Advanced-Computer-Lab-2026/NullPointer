import { describe, it, expect } from 'vitest';
import { courses as catalogue, validateSeedCourses } from '../seeds/03-courses.seed.js';
import { curriculumCourses, evalCourses, projectCourses, validateEvalCourses } from '../seeds/eval/curriculum.js';
import { DEMO_COURSES, DEMO_STUDENTS } from '../seeds/18-bachelor-project-demo.seed.js';
import { SCENARIO_COURSES } from '../seeds/14-graduation-plan-demo.seed.js';
import { courseGroup, ENGLISH_COURSE_CODES } from '../src/services/bachelorProject.service.js';
import { BACHELOR_PROJECT_COURSE_CODE } from '../src/services/bachelorTerm.js';
import { CREDIT_HOUR_LIMITS } from '../src/config/constants.js';

// REQ-060: the bachelor project is a catalogue course in both catalogues, and the demo seed can show every state.
const project = catalogue.find((c) => c.code === BACHELOR_PROJECT_COURSE_CODE);

describe('the bachelor project course (REQ-060)', () => {
  it('is in the normal catalogue for both majors, semester 8, Winter and Spring, 20 hours', () => {
    expect(project).toMatchObject({
      name: 'Bachelor Project',
      creditHours: 20,
      type: 'core',
      majors: ['CSEN', 'DMET'],
      offeringSeasons: ['Winter', 'Spring'],
    });
    expect(project.recommendedSemesters).toEqual([
      { major: 'CSEN', semester: 8 },
      { major: 'DMET', semester: 8 },
    ]);
    expect(() => validateSeedCourses(catalogue)).not.toThrow();
  });

  it('is in the evaluation catalogue with the same values, but never in a cohort curriculum', () => {
    const evalProject = evalCourses.find((c) => c.code === BACHELOR_PROJECT_COURSE_CODE);
    const pick = ({ creditHours, lectureHours, tutorialHours, labHours, majors, offeringSeasons }) => ({
      creditHours,
      lectureHours,
      tutorialHours,
      labHours,
      majors,
      offeringSeasons,
    });
    expect(pick(evalProject)).toEqual(pick(project));
    expect(projectCourses).toHaveLength(1);
    expect(curriculumCourses.some((c) => c.code === BACHELOR_PROJECT_COURSE_CODE)).toBe(false);
    expect(() => validateEvalCourses()).not.toThrow();
  });

  it('has the same hours in the graduation-plan demo (seed 14), which no longer removes it', () => {
    const scenario = SCENARIO_COURSES.find((c) => c.code === BACHELOR_PROJECT_COURSE_CODE);
    expect(scenario.creditHours).toBe(project.creditHours);
  });
});

describe('the bachelor project demo seed (REQ-060)', () => {
  it('has valid catalogue courses: three core and two humanities options', () => {
    expect(() => validateSeedCourses(DEMO_COURSES)).not.toThrow();
    expect(DEMO_COURSES.map((c) => [c.code, courseGroup(c)])).toEqual([
      ['CSEN 961', 'core'],
      ['CSEN 962', 'core'],
      ['CSEN 963', 'core'],
      ['CSEN 1004', 'humanities'],
      ['HUMA 1001', 'humanities'],
    ]);
  });

  it('fits the project with the largest pick (2 core + 2 humanities) within the 34-hour maximum', () => {
    const hours = (code) => DEMO_COURSES.find((c) => c.code === code).creditHours;
    const largest = project.creditHours + hours('CSEN 961') + hours('CSEN 962') + hours('CSEN 1004') + hours('HUMA 1001');
    expect(largest).toBeLessThanOrEqual(CREDIT_HOUR_LIMITS.maximumHours);
  });

  it('shows every state: no project, pending, approved, released and not eligible', () => {
    expect(DEMO_STUDENTS.map((s) => s.project?.status ?? (s.missingEnglish ? 'not eligible' : 'none'))).toEqual([
      'none',
      'pending',
      'approved',
      'withdrawn',
      'not eligible',
    ]);
    for (const code of DEMO_STUDENTS.flatMap((s) => s.missingEnglish ?? [])) {
      expect(ENGLISH_COURSE_CODES).toContain(code);
    }
    for (const code of DEMO_STUDENTS.flatMap((s) => s.project?.courses ?? [])) {
      expect(DEMO_COURSES.map((c) => c.code)).toContain(code);
    }
  });
});
