import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import WeeklySchedule from '../src/components/WeeklySchedule';
import WeeklyCalendar from '../src/components/WeeklyCalendar';

describe('shared Timetable look (Wovn re-skin)', () => {
  it('WeeklySchedule draws sessions in the GUC grid and marks empty days as days off', () => {
    render(
      <WeeklySchedule
        sessions={[
          { key: 'a', day: 'Saturday', startTime: '08:30', endTime: '10:30', title: 'CSEN 701', subtitle: 'Lecture - H12' },
          { key: 'b', day: 'Monday', startTime: '10:45', endTime: '12:45', title: 'CSEN 702', subtitle: 'Lab - C7.203', week: 'A' },
        ]}
      />,
    );
    const grid = screen.getByRole('region', { name: 'Weekly schedule' });
    expect(within(grid).getByText('CSEN 701')).toBeTruthy();
    expect(within(grid).getByText('Wk A')).toBeTruthy();
    expect(within(grid).getAllByText('Day off')).toHaveLength(4);
    expect(within(grid).getByText('1st')).toBeTruthy();
  });

  it('WeeklyCalendar uses the same grid and lists sessions outside the standard slots', () => {
    render(
      <WeeklyCalendar
        days={[
          {
            day: 'Sunday',
            isDayOff: false,
            sessions: [
              { slotId: 's1', courseCode: 'DMET 502', type: 'tutorial', groupNumber: 4, startTime: '10:45', endTime: '12:45', room: 'C3.110' },
              { slotId: 's2', courseCode: 'CSEN 703', type: 'lecture', groupNumber: 1, startTime: '18:00', endTime: '19:30', room: 'H1' },
            ],
          },
          { day: 'Monday', isDayOff: true, sessions: [] },
        ]}
      />,
    );
    expect(screen.getByRole('region', { name: 'Weekly schedule' })).toBeTruthy();
    expect(screen.getByText('DMET 502')).toBeTruthy();
    expect(screen.getByText('Tutorial 4 · C3.110')).toBeTruthy();
    expect(screen.getByText(/Outside the standard slots: CSEN 703/)).toBeTruthy();
  });

  it('shows the four 2-hour GUC slots as its columns', () => {
    render(<WeeklySchedule sessions={[]} />);
    const grid = screen.getByRole('region', { name: 'Weekly schedule' });
    for (const [label, time] of [
      ['1st', '08:30–10:30'],
      ['2nd', '10:45–12:45'],
      ['3rd', '13:00–15:00'],
      ['4th', '15:15–17:15'],
    ]) {
      expect(within(grid).getByText(label)).toBeTruthy();
      expect(within(grid).getByText(time)).toBeTruthy();
    }
    expect(within(grid).queryByText('5th')).toBeNull();
  });

  it('places each 2-hour class in its own slot column', () => {
    // The slot column of a class: the grid column of its cell, minus the day column.
    const slotColumnOf = (text) => {
      let el = screen.getByText(text);
      while (el && !getComputedStyle(el).gridColumn) el = el.parentElement;
      return Number(getComputedStyle(el).gridColumn) - 1;
    };
    render(
      <WeeklySchedule
        sessions={[
          { key: 'a', day: 'Saturday', startTime: '08:30', endTime: '10:30', title: 'CSEN 701', subtitle: 'Lecture' },
          { key: 'b', day: 'Saturday', startTime: '10:45', endTime: '12:45', title: 'CSEN 702', subtitle: 'Tutorial' },
          { key: 'c', day: 'Saturday', startTime: '13:00', endTime: '15:00', title: 'CSEN 703', subtitle: 'Lab' },
          { key: 'd', day: 'Saturday', startTime: '15:15', endTime: '17:15', title: 'CSEN 704', subtitle: 'Lecture' },
        ]}
      />,
    );
    expect(['CSEN 701', 'CSEN 702', 'CSEN 703', 'CSEN 704'].map(slotColumnOf)).toEqual([1, 2, 3, 4]);
    expect(screen.queryByText(/Outside the standard slots/)).toBeNull();
  });
});
