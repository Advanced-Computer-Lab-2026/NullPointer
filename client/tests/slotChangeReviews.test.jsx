import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SlotChangeReviewsPage from '../src/pages/slotChangeReviews/SlotChangeReviewsPage';
import SlotChangeReviewDetailsPage from '../src/pages/slotChangeReviews/SlotChangeReviewDetailsPage';
import { getAdvisorDropdownData } from '../src/api/advisor';
import {
  decideSlotChangeRequest,
  getSlotChangeReview,
  listSlotChangeReviewCourses,
  listSlotChangeReviews,
} from '../src/api/slotChangeReviews';
import { navItems, routes } from '../src/areas/slotChangeReviews';
import { AuthContext } from '../src/context/AuthContext';

vi.mock('../src/api/slotChangeReviews', () => ({
  decideSlotChangeRequest: vi.fn(),
  getSlotChangeReview: vi.fn(),
  listSlotChangeReviewCourses: vi.fn(),
  listSlotChangeReviews: vi.fn(),
}));
vi.mock('../src/api/advisor', () => ({ getAdvisorDropdownData: vi.fn() }));

const REQUEST = {
  _id: 'request-1',
  student: { fullName: 'Mona Ali', studentId: '64-12345' },
  advisor: { fullName: 'Hana Adel', email: 'hana.adel@guc.edu.eg' },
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
    advisor: { fullName: 'Hana Adel', email: 'hana.adel@guc.edu.eg' },
    response: {},
    comparison: {
      currentSlot: {
        ...REQUEST.currentSlot,
        remainingSeats: 1,
        hasAvailableSeat: true,
        hasTimetableClash: false,
        clashesWith: [],
      },
      alternatives: [
        {
          slotId: 'slot-3',
          day: 'Thursday',
          startTime: '12:00',
          endTime: '13:30',
          room: 'C5.202',
          groupNumber: 3,
          remainingSeats: 2,
          hasAvailableSeat: true,
          hasTimetableClash: true,
          clashesWith: [{ courseCode: 'DMET 502', slotType: 'lecture' }],
        },
      ],
    },
    history: [{ status: 'pending', at: REQUEST.createdAt, note: 'Submitted' }],
  });
  decideSlotChangeRequest.mockResolvedValue({ ...REQUEST, status: 'approved', response: {}, comparison: { alternatives: [] } });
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
    expect(screen.getByText('Hana Adel')).toBeTruthy();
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
      submittedFrom: '',
      submittedTo: '',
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
          details: [{ path: 'submittedFrom', message: 'Submission start date must be valid' }],
        },
      },
    });
    renderPage();

    expect(await screen.findByText('Submission start date must be valid')).toBeTruthy();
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
        submittedFrom: '',
        submittedTo: '',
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
          submittedFrom: '',
          submittedTo: '',
          page: 1,
        }),
      { timeout: 1000 },
    );
  });

  it('opens the selected displayed result in its request detail page', async () => {
    render(
      <AuthContext.Provider value={{ user: null }}>
        <MemoryRouter initialEntries={['/slot-change-reviews?q=CSEN']}>
          <Routes>
            <Route path="/slot-change-reviews" element={<SlotChangeReviewsPage />} />
            <Route path="/slot-change-reviews/:id" element={<SlotChangeReviewDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    fireEvent.click(await screen.findByText('Mona Ali (64-12345)'));

    expect(await screen.findByText('Slot-change request: CSEN 704')).toBeTruthy();
    expect(getSlotChangeReview).toHaveBeenCalledWith('request-1');
    expect(screen.getByText('mona@student.guc.edu.eg')).toBeTruthy();
    expect(screen.getByText('Hana Adel')).toBeTruthy();
    expect(screen.getByText('Slot comparison')).toBeTruthy();
    expect(screen.getAllByText('Seats left')).toHaveLength(3);
    expect(screen.getByText(/Clashes with DMET 502 lecture/)).toBeTruthy();
    expect(screen.getByText('No ready-to-use alternatives')).toBeTruthy();
    expect(screen.getByText('Unavailable alternatives')).toBeTruthy();
    // An unavailable slot (full or clashing) can never be approved from the page.
    expect(screen.queryByRole('button', { name: 'Approve this slot' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to requests' })).toBeNull();
  });

  it('passes the selected request status, course and submission-date range filters', async () => {
    renderPage();
    await screen.findByText('Mona Ali (64-12345)');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Request status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Approved' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Course' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CSEN 704' }));
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-11-08' } });
    fireEvent.change(screen.getByLabelText('Submitted to'), { target: { value: '2026-11-09' } });

    await waitFor(() =>
      expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
        q: '',
        status: 'approved',
        advisorId: '',
        courseCode: 'CSEN 704',
        submittedFrom: '2026-11-08',
        submittedTo: '2026-11-09',
        page: 1,
      }),
    );
  });

  it('shows a warning and does not request an invalid submission-date range', async () => {
    render(
      <AuthContext.Provider value={{ user: null }}>
        <MemoryRouter initialEntries={['/slot-change-reviews?submittedFrom=2026-11-10&submittedTo=2026-11-09']}>
          <SlotChangeReviewsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText(/end date is before the start date/i)).toBeTruthy();
    expect(listSlotChangeReviews).not.toHaveBeenCalled();
  });

  it('lets a Coordinator filter requests by Advisor', async () => {
    getAdvisorDropdownData.mockResolvedValue({
      advisors: [{ _id: '507f1f77bcf86cd799439011', fullName: 'Ahmed Hassan' }],
    });
    renderPage({ role: 'coordinator' });
    await screen.findByText('Mona Ali (64-12345)');
    // Advisor sits next to the search with the other two filters (UI revamp: three filters, no Filters button).
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Advisor' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ahmed Hassan' }));

    await waitFor(() =>
      expect(listSlotChangeReviews).toHaveBeenLastCalledWith({
        q: '',
        status: '',
        advisorId: '507f1f77bcf86cd799439011',
        courseCode: '',
        submittedFrom: '',
        submittedTo: '',
        page: 1,
      }),
    );
  });

  it('loads the request detail again when Try again is pressed after an error', async () => {
    getSlotChangeReview.mockRejectedValueOnce(new Error('Could not load the request'));
    render(
      <MemoryRouter initialEntries={['/slot-change-reviews/request-1']}>
        <Routes>
          <Route path="/slot-change-reviews/:id" element={<SlotChangeReviewDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Something went wrong')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Slot-change request: CSEN 704')).toBeTruthy();
    expect(getSlotChangeReview).toHaveBeenCalledTimes(2);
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

  it('approves the exact ready-to-use replacement slot with an optional response note', async () => {
    getSlotChangeReview.mockResolvedValue({
      ...REQUEST,
      response: {},
      comparison: {
        currentSlot: null,
        alternatives: [
          {
            slotId: 'slot-4',
            day: 'Thursday',
            startTime: '12:00',
            endTime: '13:30',
            room: 'C5.202',
            groupNumber: 4,
            remainingSeats: 2,
            hasAvailableSeat: true,
            hasTimetableClash: false,
            clashesWith: [],
          },
        ],
      },
      history: [],
    });
    render(
      <MemoryRouter initialEntries={['/slot-change-reviews/request-1']}>
        <Routes>
          <Route path="/slot-change-reviews/:id" element={<SlotChangeReviewDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Approve this slot' }));
    expect(await screen.findByText('Approve this slot change')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Response note'), { target: { value: 'Approved for group 4.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve slot change' }));

    await waitFor(() =>
      expect(decideSlotChangeRequest).toHaveBeenCalledWith('request-1', {
        decision: 'approved',
        replacementSlotId: 'slot-4',
        responseNote: 'Approved for group 4.',
      }),
    );
    // The page shows the decided request returned by the server instead of staying on the loading state.
    expect(await screen.findByText('Slot-change request: CSEN 704')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve this slot' })).toBeNull());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reject request' })).toBeNull());
  });

  it('offers a rejection dialog with an optional response note', async () => {
    render(
      <MemoryRouter initialEntries={['/slot-change-reviews/request-1']}>
        <Routes>
          <Route path="/slot-change-reviews/:id" element={<SlotChangeReviewDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Reject request' }));
    expect(await screen.findByText('Reject this slot change')).toBeTruthy();
    expect(screen.getByText(/without changing the student schedule or any slot capacity/i)).toBeTruthy();
  });
});
