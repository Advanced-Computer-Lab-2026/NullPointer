import { describe, expect, it } from 'vitest';
import {
  buildDays,
  hasChanges,
  removeCourse,
  sessionsFromPicks,
  setPickWeek,
  togglePick,
} from '../src/utils/draftSchedule';

// REQ-074: the draft editor's calendar preview and pick helpers.
const slot = (id, type, day, startTime, endTime) => ({
  id,
  type,
  groupNumber: 1,
  day,
  startTime,
  endTime,
  room: 'H1',
});
const offerings = [
  {
    id: 'o1',
    code: 'CSEN 301',
    name: 'Data Structures',
    creditHours: 6,
    instructors: ['Dr. A'],
    slots: [
      slot('s1', 'lecture', 'Saturday', '08:15', '09:45'),
      slot('s2', 'lab', 'Monday', '10:00', '11:30'),
    ],
  },
  {
    id: 'o2',
    code: 'MATH 301',
    name: 'Mathematics III',
    creditHours: 8,
    instructors: [],
    slots: [slot('s3', 'tutorial', 'Saturday', '08:15', '09:45')],
  },
];

describe('REQ-074 draft editor helpers', () => {
  it('turns picks into calendar sessions and skips unknown slots', () => {
    const sessions = sessionsFromPicks(offerings, [
      { offeringId: 'o1', slotId: 's2', week: 'A' },
      { offeringId: 'o1', slotId: 'gone' },
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ courseCode: 'CSEN 301', type: 'lab', week: 'A' });
  });

  it('marks clashes and days off', () => {
    const days = buildDays(
      sessionsFromPicks(offerings, [
        { offeringId: 'o1', slotId: 's1' },
        { offeringId: 'o2', slotId: 's3' },
      ]),
    );
    const saturday = days.find((d) => d.day === 'Saturday');
    expect(saturday.sessions.every((s) => s.hasClash)).toBe(true);
    expect(days.filter((d) => d.isDayOff).map((d) => d.day)).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
    ]);
  });

  it('does not count week A against week B as a clash', () => {
    const days = buildDays(
      sessionsFromPicks(offerings, [
        { offeringId: 'o1', slotId: 's1', week: 'A' },
        { offeringId: 'o2', slotId: 's3', week: 'B' },
      ]),
    );
    expect(days[0].sessions.some((s) => s.hasClash)).toBe(false);
  });

  it('toggles, sets the week of and removes picks', () => {
    let picks = togglePick([], 'o1', 's1');
    picks = togglePick(picks, 'o1', 's2');
    expect(picks).toHaveLength(2);
    picks = setPickWeek(picks, 's2', 'B');
    expect(picks[1].week).toBe('B');
    expect(togglePick(picks, 'o1', 's1')).toHaveLength(1);
    expect(removeCourse(picks, 'o1')).toEqual([]);
  });

  it('notices unsaved changes, ignoring order', () => {
    const saved = [
      { slotId: 's1', week: null },
      { slotId: 's2', week: 'A' },
    ];
    expect(hasChanges(saved, [...saved].reverse())).toBe(false);
    expect(hasChanges(saved, [saved[0]])).toBe(true);
    expect(hasChanges(saved, [saved[0], { slotId: 's2', week: 'B' }])).toBe(true);
  });
});
