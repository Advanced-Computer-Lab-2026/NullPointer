import { describe, it, expect } from 'vitest';
import { assignRooms, seatsOf, roomsLabel } from '../src/services/examTimetable/rooms.js';
import { buildExamEvents, examKey } from '../src/services/calendarEvents.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';

// Sprint 3 final exams: room assignment, exam calendar events (REQ-116 sync) and the publish notification.
const exam = (id, studentCount, period = 0, date = '2027-01-10') => ({
  _id: id,
  offering: `o${id}`,
  courseCode: `C${id}`,
  date: new Date(`${date}T00:00:00Z`),
  period,
  studentCount,
});

describe('seatsOf', () => {
  it('uses the total room capacity, else seatsPerPeriod', () => {
    expect(seatsOf({ rooms: [{ name: 'A', capacity: 30 }, { name: 'B', capacity: 20 }], seatsPerPeriod: 5 })).toBe(50);
    expect(seatsOf({ rooms: [], seatsPerPeriod: 5 })).toBe(5);
    expect(seatsOf({})).toBeNull();
  });
});

describe('assignRooms', () => {
  const rooms = [
    { name: 'Big', capacity: 100 },
    { name: 'Mid', capacity: 40 },
    { name: 'Small', capacity: 20 },
  ];

  it('gives an exam the smallest room that holds it', () => {
    const [a] = assignRooms([exam('1', 35)], rooms);
    expect(a.rooms).toEqual([{ name: 'Mid', seats: 35 }]);
    expect(a.unseated).toBe(0);
  });

  it('splits a big exam over rooms and never shares a room within a period', () => {
    const result = assignRooms([exam('1', 120), exam('2', 15)], rooms);
    expect(result[0].rooms.reduce((s, r) => s + r.seats, 0)).toBe(120);
    const used = result.flatMap((e) => e.rooms.map((r) => r.name));
    expect(new Set(used).size).toBe(used.length);
    expect(result[1].unseated + result[1].rooms.reduce((s, r) => s + r.seats, 0)).toBe(15);
  });

  it('reuses rooms in another period and counts students with no seat', () => {
    const result = assignRooms([exam('1', 150, 0), exam('2', 150, 1)], rooms);
    expect(result[0].unseated).toBe(0);
    expect(result[1].unseated).toBe(0);
    const over = assignRooms([exam('1', 200)], rooms);
    expect(over[0].unseated).toBe(40);
  });

  it('leaves exams without rooms when no rooms are set', () => {
    expect(assignRooms([exam('1', 10)], [])[0]).toMatchObject({ rooms: [], unseated: 0 });
  });

  it('labels rooms for the CSV', () => {
    expect(roomsLabel([{ name: 'H12', seats: 40 }, { name: 'H13', seats: 5 }])).toBe('H12 (40), H13 (5)');
  });
});

describe('buildExamEvents', () => {
  const mine = {
    published: true,
    term: { id: 't1', academicYear: '2026/2027', season: 'Winter' },
    exams: [
      { offeringId: 'o1', courseCode: 'CSEN 701', courseName: 'Embedded Systems', date: '2027-01-10T00:00:00.000Z', startTime: '09:00', endTime: '11:00', rooms: [{ name: 'H12', seats: 40 }] },
      { offeringId: 'o2', courseCode: 'CSEN 702', courseName: 'Micro', date: '2027-01-11T00:00:00.000Z', startTime: null, endTime: null, rooms: [] },
    ],
  };

  it('makes one Cairo-time event per exam with its room, skipping exams with no time', () => {
    const { events, skipped } = buildExamEvents(mine);
    expect(skipped).toBe(1);
    expect(events).toEqual([
      {
        key: examKey('t1', mine.exams[0]),
        event: expect.objectContaining({
          summary: 'Final exam: CSEN 701 Embedded Systems',
          location: 'H12',
          start: { dateTime: '2027-01-10T09:00:00', timeZone: 'Africa/Cairo' },
          end: { dateTime: '2027-01-10T11:00:00', timeZone: 'Africa/Cairo' },
        }),
      },
    ]);
    expect(events[0].event.recurrence).toBeUndefined();
    expect(events[0].key).toBe('exam:t1:o1');
  });

  it('makes nothing before the timetable is published', () => {
    expect(buildExamEvents({ published: false, exams: [] })).toEqual({ events: [], skipped: 0 });
    expect(buildExamEvents(null)).toEqual({ events: [], skipped: 0 });
  });
});

describe('examSchedule.published notification', () => {
  it('is for students and names the term', () => {
    const event = NOTIFICATION_EVENTS['examSchedule.published'];
    expect(event.audience).toEqual(['normal_student', 'advising_student']);
    expect(event.message({ termLabel: 'Winter 2026/2027' })).toContain('for Winter 2026/2027');
  });
});
