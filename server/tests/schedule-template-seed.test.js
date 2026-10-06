import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { validateTemplate } from '../src/services/scheduleTemplateRules.js';
import { demoTerm, demoCourses, demoSlots } from '../seeds/02-schedule-template-demo.seed.js';

// Checks the REQ-028 demo seed against the real schemas (no database needed).
describe('schedule template demo seed', () => {
  const offerings = demoCourses.map((course) => {
    const offering = new Offering({
      course: new mongoose.Types.ObjectId(),
      term: new mongoose.Types.ObjectId(),
      instructors: ['Demo Instructor'],
      eligibleGroups: [{ major: 'CS', semester: 1 }],
      isPublished: true,
      slots: demoSlots[course.code],
    });
    return { offering, course };
  });

  it('every term, course and offering is valid', async () => {
    await new Term(demoTerm).validate();
    for (const { offering, course } of offerings) {
      await new Course(course).validate();
      await offering.validate();
    }
  });

  it('group 1 forms a complete template, with PHYS 101 and EDPT 201 alternating on Thursday', () => {
    const cohort = offerings.map(({ offering, course }) => ({ ...offering.toObject(), course }));
    const picks = cohort.map((o) => {
      const groupOne = o.slots.filter((s) => s.groupNumber === 1);
      return {
        offering: o._id,
        slots: groupOne.map((s) => {
          const isThursdayLecture = s.day === 'Thursday' && s.type === 'lecture';
          if (!isThursdayLecture) return { slotId: s._id };
          return { slotId: s._id, week: o.course.code === 'PHYS 101' ? 'A' : 'B' };
        }),
      };
    });
    expect(validateTemplate({ courses: picks, offerings: cohort, requireComplete: true })).toEqual(
      [],
    );
  });
});
