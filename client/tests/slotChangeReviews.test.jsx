import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SlotChangeReviewsPage from '../src/pages/slotChangeReviews/SlotChangeReviewsPage';
import { getAdvisorDropdownData } from '../src/api/advisor';
import { listSlotChangeReviewCourses, listSlotChangeReviews } from '../src/api/slotChangeReviews';
import { navItems, routes } from '../src/areas/slotChangeReviews';
import { AuthContext } from '../src/context/AuthContext';

vi.mock('../src/api/slotChangeReviews', () => ({
  listSlotChangeReviewCourses: vi.fn(),
  listSlotChangeReviews: vi.fn(),
}));
vi.mock('../src/api/advisor', () => ({ getAdvisorDropdownData: vi.fn() }));

const REQUEST = {
  _id: 'request-1',
  student: { fullName: 'Mona Ali', studentId: '64-12345' },
  courseCode: 'CSEN 704',
  slotType: 'lab',
  currentSlot: {
    day: 'Tuesday',
    startTime: '10:00',
    endTime: '11:30',
    room: 'C5.201',
    groupNumber: 2,
  },
  preferenceNote: 'A morning group would help',
  status: 'pending',
  createdAt: '2026-11-09T10:00:00.000Z',
};

const result = (items, meta = { page: 1, limit: 20, total: items.length, pages: 1 }) => ({
  items,
  meta,
});

beforeEach(() => {
  vi.resetAllMocks();
  listSlotChangeReviews.mockResolvedValue(result([REQUEST]));
  listSlotChangeReviewCourses.mockResolvedValue(['CSEN 704']);
  getAdvisorDropdownData.mockResolvedValue({ advisors: [] });
});

// Renders the list within the router required by URL-backed pagination state.
const renderPage = (user = null) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <MemoryRouter>
        <SlotChangeReviewsPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );

describe('SlotChangeReviewsPage (REQ-043)', () => {
  it('renders the staff-visible request with student, slot and status information', async () => {
    renderPage();
    expect(await screen.findByText('Mona Ali (64-12345)')).toBeTruthy();
    expect(screen.getByText('CSEN 704')).toBeTruthy();
    expect(screen.getByText('Lab')).toBeTruthy();
    expect(screen.getByText('Tuesday 10:00-11:30, C5.201 (group 2)')).toBeTruthy();
    expect(screen.getByText('A morning group would help')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(listSlotChangeReviews).toHaveBeenCalledWith({
      q: '',
      status: '',
      advisorId: '',
      courseCode: '',
      submittedOn: '',
      page: 1,
    });
  });

  it('shows an explanatory empty state', async () => {
    listSlotChangeReviews.mockResolvedValue(result([], { page: 1, limit: 20, total: 0, pages: 0 }));
    renderPage();
    expect(await screen.findByText('No slot-change requests')).toBeTruthy();
  });

  it('retries after a list error', async () => {
    listSlotChangeReviews.mockRejectedValueOnce(new Error('Could not load requests'));
    renderPage();
    expect((await screen.findAllByText('Something went wrong')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(listSlotChangeReviews).toHaveBeenCalledTimes(2));
  });

  it('shows the server validation detail instead of a generic validation error', async () => {
    listSlotChangeReviews.mockRejectedValueOnce({
      response: {
        data: {
          message: 'Validation failed',
          details: [{ path: 'submittedOn', message: 'Submission date must be a valid ISO date' }],
        },
      },
    });
    renderPage();

    expect(await screen.findByText('Submission date must be a valid ISO date')).toBeTruthy();
  });

  it('requests the selected pagination page', async () => {
    listSlotChangeReviews.mockResolvedValue(
      result([REQUEST], { page: 1, limit: 1, total: 2, pages: 2 }),
    );
    renderPage();
    const next = await screen.findByRole('button', { name: /next page/i });
    fireEvent.click(next);
    await waitFor(() =>
      expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
        q: '',
        status: '',
        advisorId: '',
        courseCode: '',
        submittedOn: '',
        page: 2,
      }),
    );
  });

  it('searches by student ID, student name or course code through the URL-backed filter', async () => {
    renderPage();
    await screen.findByText('Mona Ali (64-12345)');
    fireEvent.change(screen.getByRole('textbox', { name: /search by student id/i }), {
      target: { value: 'CSEN 704' },
    });

    await waitFor(
      () =>
        expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
          q: 'CSEN 704',
          status: '',
          advisorId: '',
          courseCode: '',
          submittedOn: '',
          page: 1,
        }),
      { timeout: 1000 },
    );
  });

  it('passes the selected request status, course and submission date filters', async () => {
    renderPage();
    await screen.findByText('Mona Ali (64-12345)');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Request status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Approved' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Course' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CSEN 704' }));
    fireEvent.change(screen.getByLabelText('Submission date'), { target: { value: '2026-11-09' } });

    await waitFor(() =>
      expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
        q: '',
        status: 'approved',
        advisorId: '',
        courseCode: 'CSEN 704',
        submittedOn: '2026-11-09',
        page: 1,
      }),
    );
  });

  it('lets a Coordinator filter requests by Advisor', async () => {
    getAdvisorDropdownData.mockResolvedValue({
      advisors: [{ _id: '507f1f77bcf86cd799439011', fullName: 'Ahmed Hassan' }],
    });
    renderPage({ role: 'coordinator' });
    await screen.findByText('Mona Ali (64-12345)');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Advisor' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ahmed Hassan' }));

    await waitFor(() =>
      expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
        q: '',
        status: '',
        advisorId: '507f1f77bcf86cd799439011',
        courseCode: '',
        submittedOn: '',
        page: 1,
      }),
    );
  });

  it('registers the route and sidebar link for advisors and coordinators only', () => {
    expect(routes[0].roles).toEqual(['advisor', 'coordinator']);
    expect(navItems[0]).toMatchObject({
      label: 'Slot-change requests',
      path: '/slot-change-reviews',
      roles: ['advisor', 'coordinator'],
    });
  });
});
