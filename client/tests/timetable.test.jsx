import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import WeeklySchedule from '../src/components/WeeklySchedule';
import WeeklyCalendar from '../src/components/WeeklyCalendar';

describe('shared Timetable look (Wovn re-skin)', () => {
  it('WeeklySchedule draws sessions in the GUC grid and marks empty days as days off', () => {
    render(
      <WeeklySchedule
        sessions={[
          { key: 'a', day: 'Saturday', startTime: '08:15', endTime: '09:45', title: 'CSEN 701', subtitle: 'Lecture - H12' },
          { key: 'b', day: 'Monday', startTime: '10:00', endTime: '11:30', title: 'CSEN 702', subtitle: 'Lab - C7.203', week: 'A' },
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
              { slotId: 's1', courseCode: 'DMET 502', type: 'tutorial', groupNumber: 4, startTime: '11:45', endTime: '13:15', room: 'C3.110' },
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
});
