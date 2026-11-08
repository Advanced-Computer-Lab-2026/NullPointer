import { describe, it, expect } from 'vitest';
import {
  buildCalendarEvents,
  firstOccurrence,
  localDateIn,
  sessionKey,
  untilUtc,
} from '../src/services/calendarEvents.js';

// REQ-116: recurring events for the teaching period, in the university time zone, with course code and name,
// slot type, time, room and instructor when available. Pure functions, no database.

// Saturday 19 September 2026, 00:00 in Cairo (summer time, UTC+3) to Thursday 31 December 2026 (winter time, UTC+2).
const TERM = {
  id: 'term1',
  academicYear: '2026/2027',
  season: 'Winter',
  teachingStart: new Date('2026-09-18T21:00:00Z'),
  teachingEnd: new Date('2026-12-31T00:00:00Z'),
};

const session = (over = {}) => ({
  offeringId: 'off1',
  courseCode: 'CSEN 102',
  courseName: 'Introduction to Computer Science',
  instructors: ['Dr. Mervat Abuelkheir'],
  slotId: 'slot1',
  type: 'lecture',
  groupNumber: 3,
  day: 'Saturday',
  startTime: '08:30',
  endTime: '10:00',
  room: 'H13',
  week: null,
  ...over,
});

const scheduleWith = (sessions, term = TERM) => ({
  term,
  days: [{ day: 'Saturday', sessions }],
});

describe('date helpers (REQ-116)', () => {
  it('reads the date in Cairo, not in UTC', () => {
    expect(localDateIn('2026-09-18T22:30:00Z')).toBe('2026-09-19'); // 01:30 in Cairo
    expect(localDateIn('2026-09-18T20:30:00Z')).toBe('2026-09-18'); // 23:30 in Cairo
  });

  it('finds the first matching weekday on or after the first teaching day', () => {
    expect(firstOccurrence('2026-09-19', 'Saturday')).toBe('2026-09-19'); // same day
    expect(firstOccurrence('2026-09-19', 'Monday')).toBe('2026-09-21');
    expect(firstOccurrence('2026-09-21', 'Saturday')).toBe('2026-09-26'); // teaching starts mid-week
  });

  it('starts week A in teaching week 1 and week B one week later', () => {
    expect(firstOccurrence('2026-09-19', 'Monday', 'A')).toBe('2026-09-21');
    expect(firstOccurrence('2026-09-19', 'Monday', 'B')).toBe('2026-09-28');
  });

  it('ends the repetition at the end of the last teaching day in Cairo, written in UTC', () => {
    expect(untilUtc('2026-12-31')).toBe('20261231T215959Z'); // winter time, UTC+2
    expect(untilUtc('2026-07-15')).toBe('20260715T205959Z'); // summer time, UTC+3
  });

  it('names a session by term, offering, slot and week', () => {
    expect(sessionKey('t', session())).toBe('t:off1:slot1:weekly');
    expect(sessionKey('t', session({ week: 'B' }))).toBe('t:off1:slot1:B');
  });
});

describe('buildCalendarEvents (REQ-116)', () => {
  it('makes one weekly event in Cairo time for the teaching period', () => {
    const { events, skipped } = buildCalendarEvents(scheduleWith([session()]));
    expect(skipped).toBe(0);
    expect(events).toHaveLength(1);
    const [{ key, event }] = events;
    expect(key).toBe('term1:off1:slot1:weekly');
    expect(event.start).toEqual({ dateTime: '2026-09-19T08:30:00', timeZone: 'Africa/Cairo' });
    expect(event.end).toEqual({ dateTime: '2026-09-19T10:00:00', timeZone: 'Africa/Cairo' });
    expect(event.recurrence).toEqual(['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20261231T215959Z']);
  });

  it('repeats a week A/B session every other week, week B starting one week later', () => {
    const { events } = buildCalendarEvents(
      scheduleWith([
        session({ slotId: 'a', type: 'tutorial', day: 'Monday', week: 'A' }),
        session({ slotId: 'b', type: 'lab', day: 'Monday', week: 'B' }),
      ]),
    );
    const [a, b] = events.map((e) => e.event);
    expect(a.start.dateTime).toBe('2026-09-21T08:30:00');
    expect(b.start.dateTime).toBe('2026-09-28T08:30:00');
    expect(a.recurrence[0]).toContain('INTERVAL=2');
    expect(b.recurrence[0]).toContain('INTERVAL=2');
    expect(a.summary).toContain('(week A)');
  });

  it('puts course code and name, slot type, time, room and instructor in the event', () => {
    const { event } = buildCalendarEvents(scheduleWith([session()])).events[0];
    expect(event.summary).toBe('CSEN 102 Introduction to Computer Science - Lecture');
    expect(event.location).toBe('H13');
    expect(event.description).toContain('Course: CSEN 102 Introduction to Computer Science');
    expect(event.description).toContain('Slot type: Lecture');
    expect(event.description).toContain('Time: Saturday 08:30-10:00 (Africa/Cairo), every week');
    expect(event.description).toContain('Room: H13');
    expect(event.description).toContain('Instructor: Dr. Mervat Abuelkheir');
    expect(event.description).toContain('Group: 3');
    expect(event.description).toContain('Term: Winter 2026/2027');
  });

  it('lists several instructors and leaves the line out when there are none', () => {
    const many = buildCalendarEvents(scheduleWith([session({ instructors: ['A', 'B'] })])).events[0].event;
    expect(many.description).toContain('Instructors: A, B');
    const none = buildCalendarEvents(scheduleWith([session({ instructors: [] })])).events[0].event;
    expect(none.description).not.toMatch(/Instructor/);
  });

  it('labels tutorials and labs', () => {
    const { events } = buildCalendarEvents(
      scheduleWith([session({ slotId: 't', type: 'tutorial' }), session({ slotId: 'l', type: 'lab' })]),
    );
    expect(events.map((e) => e.event.summary)).toEqual([
      'CSEN 102 Introduction to Computer Science - Tutorial',
      'CSEN 102 Introduction to Computer Science - Lab',
    ]);
  });

  it('skips a session with no date inside a short teaching period', () => {
    const shortTerm = { ...TERM, teachingEnd: new Date('2026-09-20T10:00:00Z') }; // Saturday to Sunday
    const { events, skipped } = buildCalendarEvents(
      scheduleWith([session(), session({ slotId: 'x', day: 'Thursday' })], shortTerm),
    );
    expect(events).toHaveLength(1);
    expect(skipped).toBe(1);
  });

  it('returns no events for an empty schedule', () => {
    expect(buildCalendarEvents(scheduleWith([]))).toEqual({ events: [], skipped: 0 });
  });

  it('refuses a term without teaching dates (409)', () => {
    expect(() => buildCalendarEvents({ term: { id: 't' }, days: [] })).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });
});
