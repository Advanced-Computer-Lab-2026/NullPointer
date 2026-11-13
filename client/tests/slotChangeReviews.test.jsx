import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SlotChangeReviewsPage from '../src/pages/slotChangeReviews/SlotChangeReviewsPage';
import SlotChangeReviewDetailsPage from '../src/pages/slotChangeReviews/SlotChangeReviewDetailsPage';
import { getSlotChangeReview, listSlotChangeReviews } from '../src/api/slotChangeReviews';
import { navItems, routes } from '../src/areas/slotChangeReviews';

vi.mock('../src/api/slotChangeReviews', () => ({
  getSlotChangeReview: vi.fn(),
  listSlotChangeReviews: vi.fn(),
}));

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
  getSlotChangeReview.mockResolvedValue({
    ...REQUEST,
    student: { ...REQUEST.student, email: 'mona@student.guc.edu.eg' },
    response: {},
    history: [{ status: 'pending', at: REQUEST.createdAt, note: 'Submitted' }],
  });
});

// Renders the list within the router required by URL-backed pagination state.
const renderPage = () =>
  render(
    <MemoryRouter>
      <SlotChangeReviewsPage />
    </MemoryRouter>,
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
    expect(listSlotChangeReviews).toHaveBeenCalledWith({ q: '', page: 1 });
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

  it('requests the selected pagination page', async () => {
    listSlotChangeReviews.mockResolvedValue(
      result([REQUEST], { page: 1, limit: 1, total: 2, pages: 2 }),
    );
    renderPage();
    const next = await screen.findByRole('button', { name: /next page/i });
    fireEvent.click(next);
    await waitFor(() => expect(listSlotChangeReviews).toHaveBeenLastCalledWith({ q: '', page: 2 }));
  });

  it('searches by student ID, student name or course code through the URL-backed filter', async () => {
    renderPage();
    await screen.findByText('Mona Ali (64-12345)');
    fireEvent.change(screen.getByRole('textbox', { name: /search by student id/i }), {
      target: { value: 'CSEN 704' },
    });

    await waitFor(
      () => expect(listSlotChangeReviews).toHaveBeenLastCalledWith({ q: 'CSEN 704', page: 1 }),
      { timeout: 1000 },
    );
  });

  it('opens the selected displayed result in its request detail page', async () => {
    render(
      <MemoryRouter initialEntries={['/slot-change-reviews?q=CSEN']}>
        <Routes>
          <Route path="/slot-change-reviews" element={<SlotChangeReviewsPage />} />
          <Route path="/slot-change-reviews/:id" element={<SlotChangeReviewDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText('Mona Ali (64-12345)'));

    expect(await screen.findByText('Slot-change request: CSEN 704')).toBeTruthy();
    expect(getSlotChangeReview).toHaveBeenCalledWith('request-1');
    expect(screen.getByText('mona@student.guc.edu.eg')).toBeTruthy();
  });

  it('registers the route and sidebar link for advisors and coordinators only', () => {
    expect(routes.map((route) => route.path)).toEqual(['/slot-change-reviews', '/slot-change-reviews/:id']);
    expect(routes[0].roles).toEqual(['advisor', 'coordinator']);
    expect(navItems[0]).toMatchObject({
      label: 'Slot-change requests',
      path: '/slot-change-reviews',
      roles: ['advisor', 'coordinator'],
    });
  });
});
