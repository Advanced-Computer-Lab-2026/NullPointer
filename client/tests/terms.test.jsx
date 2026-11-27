import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TermsPage from '../src/pages/terms/TermsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import { AuthContext } from '../src/context/AuthContext';
import { createTerm, getTerms, updateTerm } from '../src/api/terms';
import http from '../src/api/http';
import navItems from '../src/layouts/navItems';
import { NotifyProvider } from '../src/ui';
import {
  TERM_DATE_FIELDS,
  emptyTermTimes,
  emptyTermValues,
  termDateIssues,
  toIsoTermDate,
  toTermDate,
  toTermPickerDate,
  toTermTime,
  validateTermPayload,
} from '../src/utils/terms';

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  // Surface the backend envelope through the shared helper boundary.
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

// Whole-minute local instants, because the form collects a date and a minute-precise time.
const local = (day, hour, minute = 0) => new Date(2026, 9, day, hour, minute).toISOString();
const values = {
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: local(4, 20),
  termEnd: local(20, 20),
  teachingStart: local(5, 9),
  teachingEnd: local(19, 17),
  advisingDeadline: local(4, 18),
  swapDeadline: local(6, 12, 30),
};
const saved = { ...values, _id: '64b000000000000000000016' };
const LABELS = Object.fromEntries(TERM_DATE_FIELDS.map(({ name, label }) => [name, label]));

// Reset HTTP responses between mounted screens.
beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  http.get.mockResolvedValue({ data: { data: [saved], meta: { pages: 1 } } });
  http.post.mockResolvedValue({ data: { data: { term: saved } } });
  http.patch.mockResolvedValue({ data: { data: { term: saved } } });
});
// Remove rendered screens so accessibility queries cannot match stale previous cases.
afterEach(cleanup);

// UI revamp: the term views are addresses (/terms, /terms/new, /terms/:id, /terms/:id/edit), so the page needs a router.
function renderPage(entry = '/terms') {
  return render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[entry]}>
        <TermsPage />
      </MemoryRouter>
    </NotifyProvider>,
  );
}

// Sets one date-and-time field through its real date and time inputs.
function setDateTime(name, iso) {
  fireEvent.change(screen.getByLabelText(`${LABELS[name]} date`), {
    target: { value: toTermPickerDate(iso) },
  });
  fireEvent.change(screen.getByLabelText(`${LABELS[name]} time`), {
    target: { value: toTermTime(iso) },
  });
}

// Fills every field of the open form, choosing the season through its popup.
function populate(overrides = {}) {
  const all = { ...values, ...overrides };
  fireEvent.change(screen.getByRole('textbox', { name: /Academic year/ }), {
    target: { value: all.academicYear },
  });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Season/ }));
  fireEvent.click(screen.getByRole('option', { name: all.season }));
  for (const { name } of TERM_DATE_FIELDS) setDateTime(name, all[name]);
}

async function openNewForm() {
  renderPage();
  await screen.findByText('2026/2027 — Winter');
  fireEvent.click(screen.getByRole('button', { name: 'New term' }));
}

describe('term input and API contract helpers', () => {
  it.each([
    ['termEnd', '2026-10-03T20:00:00Z', 'Term end must be after term start.'],
    ['teachingEnd', '2026-10-04T20:00:00Z', 'Teaching end must be after teaching start.'],
    ['teachingStart', '2026-10-03T20:00:00Z', 'Teaching cannot start before the term starts.'],
    ['teachingEnd', '2026-10-06T20:00:00Z', 'Teaching cannot end after the term ends.'],
    [
      'advisingDeadline',
      '2026-10-06T20:00:00Z',
      'The advising deadline cannot be after teaching ends.',
    ],
    ['swapDeadline', '2026-10-06T20:00:00Z', 'The swap deadline cannot be after teaching ends.'],
  ])('reports date-order issue for %s', (field, value, message) => {
    const issue = termDateIssues({
      termStart: '2026-10-04T20:00:00Z',
      termEnd: '2026-10-05T20:00:00Z',
      teachingStart: '2026-10-04T21:00:00Z',
      teachingEnd: '2026-10-05T00:00:00Z',
      advisingDeadline: '2026-10-04T19:00:00Z',
      swapDeadline: '2026-10-04T19:00:00Z',
      [field]: value,
    });
    expect(issue).toContainEqual({ path: field, message });
  });
  it('allows equal boundaries and deadlines before the term', () => {
    expect(
      termDateIssues({
        termStart: '2026-10-04T20:00:00Z',
        termEnd: '2026-10-05T00:00:00Z',
        teachingStart: '2026-10-04T20:00:00Z',
        teachingEnd: '2026-10-05T00:00:00Z',
        advisingDeadline: '2026-10-03T00:00:00Z',
        swapDeadline: '2026-10-05T00:00:00Z',
      }),
    ).toEqual([]);
  });
  it('requires every field and checks year, season and date order', () => {
    expect(validateTermPayload({ ...values, academicYear: '2026/2028' }).academicYear).toBe(
      'Use consecutive years in YYYY/YYYY format.',
    );
    expect(validateTermPayload({ ...values, season: 'Autumn' }).season).toBe(
      'Choose Winter, Spring or Summer.',
    );
    expect(validateTermPayload({ ...values, termStart: '' }).termStart).toBe(
      'This field is required.',
    );
    expect(validateTermPayload({ ...values, termEnd: local(1, 8) }).termEnd).toBe(
      'Term end must be after term start.',
    );
    expect(validateTermPayload(values)).toEqual({});
  });
  it('starts the form empty', () => {
    expect(Object.values(emptyTermValues()).every((value) => value === '')).toBe(true);
    expect(Object.keys(emptyTermTimes())).toEqual(TERM_DATE_FIELDS.map(({ name }) => name));
  });
  // The form shows a local calendar date and minute time; the API still receives an ISO instant.
  it('converts between stored instants and the date and time inputs', () => {
    const instant = new Date(2026, 9, 4, 20, 5).toISOString();
    expect(toTermDate(instant)).toBe('04/10/2026');
    expect(toTermPickerDate(instant)).toBe('2026-10-04');
    expect(toTermTime(instant)).toBe('20:05');
    expect(toIsoTermDate('2026-10-04', '20:05')).toBe(instant);
    expect(toIsoTermDate('04/10/2026', '20:05')).toBe(instant);
    expect(toTermDate('')).toBe('');
    expect(toTermTime('not a date')).toBe('');
  });
  it('rejects rolled calendar dates and bad times', () => {
    expect(toIsoTermDate('2026-02-29', '12:00')).toBe('');
    expect(toIsoTermDate('2026-04-31', '12:00')).toBe('');
    expect(toIsoTermDate('2026-10-04', '24:00')).toBe('');
    expect(toIsoTermDate('2026-10-04', '')).toBe('');
    expect(toIsoTermDate('', '12:00')).toBe('');
  });
  // Terms beyond the first page must also appear in the list.
  it('loads every backend page', async () => {
    const second = { ...saved, _id: '64b000000000000000000017' };
    http.get
      .mockResolvedValueOnce({ data: { data: [saved], meta: { pages: 2 } } })
      .mockResolvedValueOnce({ data: { data: [second], meta: { pages: 2 } } });
    expect(await getTerms()).toEqual([saved, second]);
    expect(http.get).toHaveBeenNthCalledWith(2, '/terms', { params: { page: 2, limit: 100 } });
  });
  // Endpoint wrappers must unwrap data.term and encode IDs using shared HTTP methods.
  it('posts complete payload and patches only selected values', async () => {
    expect(await createTerm(values)).toEqual(saved);
    expect(http.post).toHaveBeenCalledWith('/terms', values);
    const patch = { advisingDeadline: '2001-01-01T00:00:00Z' };
    expect(await updateTerm('id/a', patch)).toEqual(saved);
    expect(http.patch).toHaveBeenCalledWith('/terms/id%2Fa', patch);
  });
});

describe('actual rendered term pages with mocked HTTP', () => {
  it('lists terms and opens a term to review its dates', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('2026/2027 — Winter'));
    expect(screen.getByRole('heading', { name: '2026/2027 — Winter' })).toBeDefined();
    expect(
      screen.getByText(`${toTermDate(saved.swapDeadline)} · ${toTermTime(saved.swapDeadline)}`),
    ).toBeDefined();
    // No own "All terms" button: the layout's breadcrumb leads back to the list.
    expect(screen.queryByRole('button', { name: 'All terms' })).toBeNull();
  });

  it('opens a term from its address and shows Term not found for an unknown one', async () => {
    renderPage(`/terms/${saved._id}`);
    expect(await screen.findByRole('heading', { name: '2026/2027 — Winter' })).toBeDefined();
    cleanup();
    renderPage('/terms/64b0000000000000000000ff');
    expect(await screen.findByText('Term not found')).toBeDefined();
  });
  it('retries a failed list and reports an empty list', async () => {
    http.get
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: { data: [], meta: { pages: 0 } } });
    renderPage();
    await screen.findByText('Network error');
    fireEvent.click(screen.getByRole('button', { name: /Retry|Try again/ }));
    await screen.findByText('No academic terms yet');
  });
  // Empty submissions must expose all required input errors without a network mutation.
  it('shows required errors and blocks an empty creation', async () => {
    await openNewForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    expect(screen.getByText('Could not save. Check the highlighted fields.')).toBeDefined();
    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(screen.getAllByText('Choose a valid date and time.')).toHaveLength(6);
    expect(http.post).not.toHaveBeenCalled();
  });
  it('shows a local term-end ordering error and blocks creation', async () => {
    await openNewForm();
    populate({ termEnd: local(1, 8) });
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    expect(screen.getByText('Term end must be after term start.')).toBeDefined();
    expect(http.post).not.toHaveBeenCalled();
  });
  it('creates a term, shows its details, and edits it with every field filled in', async () => {
    await openNewForm();
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    await screen.findByText('Academic term created');
    expect(http.post).toHaveBeenCalledWith('/terms', values);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit term' }));
    expect(screen.getByLabelText('Term start date').value).toBe(toTermPickerDate(saved.termStart));
    expect(screen.getByLabelText('Term start time').value).toBe(toTermTime(saved.termStart));
    setDateTime('advisingDeadline', local(3, 9));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Academic term updated');
    expect(http.patch).toHaveBeenCalledWith(`/terms/${saved._id}`, {
      ...values,
      advisingDeadline: local(3, 9),
    });
  });
  it('Cancel leaves the form without saving', async () => {
    await openNewForm();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    expect(screen.getByRole('button', { name: 'New term' })).toBeDefined();
    expect(http.post).not.toHaveBeenCalled();
  });
  it('shows server date validation beside the affected field', async () => {
    http.post.mockRejectedValue({
      response: {
        data: {
          message: 'Validation failed',
          details: [{ path: 'teachingEnd', message: 'Teaching end is invalid' }],
        },
      },
    });
    await openNewForm();
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    expect(await screen.findByText('Teaching end is invalid')).toBeDefined();
    expect(screen.getByLabelText('Teaching end date').getAttribute('aria-invalid')).toBe('true');
  });
  // Slow requests must disable the submit button, preventing duplicate submissions.
  it('shows loading and locks the button until the request resolves', async () => {
    let resolveRequest;
    http.post.mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );
    await openNewForm();
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Create term/ }).disabled).toBe(true),
    );
    await act(async () => {
      resolveRequest({ data: { data: { term: saved } } });
    });
    await screen.findByText('Academic term created');
  });
  // Backend validation, duplicates and network failures must keep what the user typed.
  it.each([
    [{ response: { data: { message: 'Duplicate academic term' } } }, 'Duplicate academic term'],
    [{ response: { data: { message: 'Academic term not found' } } }, 'Academic term not found'],
    [
      {
        response: {
          data: {
            message: 'Validation failed',
            details: [{ path: 'academicYear', message: 'Invalid year' }],
          },
        },
      },
      'Invalid year',
    ],
    [new Error('offline'), 'Network error'],
  ])('shows server/network error %j', async (error, message) => {
    http.post.mockRejectedValue(error);
    await openNewForm();
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    await screen.findByText(message);
    expect(screen.getByRole('textbox', { name: /Academic year/ }).value).toBe(values.academicYear);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create term' }).disabled).toBe(false),
    );
  });
});

describe('administrator route and navigation access', () => {
  // Session restoration must show progress without rendering protected term content prematurely.
  it('shows progress during authentication restoration', () => {
    render(
      <AuthContext.Provider value={{ user: null, loading: true }}>
        <MemoryRouter>
          <ProtectedRoute roles={['administrator']} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByRole('progressbar')).toBeDefined();
  });
  // Render the actual guard for each stakeholder rather than relying on source-text inspection.
  it.each(['administrator', 'advisor', 'coordinator', 'normal_student', 'advising_student', null])(
    'guards role %s',
    (role) => {
      render(
        <AuthContext.Provider value={{ user: role ? { role } : null, loading: false }}>
          <MemoryRouter initialEntries={['/terms']}>
            <Routes>
              <Route path="/" element={<div>Home destination</div>} />
              <Route path="/login" element={<div>Login destination</div>} />
              <Route element={<ProtectedRoute roles={['administrator']} />}>
                <Route path="/terms" element={<div>Term destination</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );
      expect(
        screen.getByText(
          role === 'administrator'
            ? 'Term destination'
            : role
              ? 'Home destination'
              : 'Login destination',
        ),
      ).toBeDefined();
      expect(navItems.find((item) => item.path === '/terms').roles).toEqual(['administrator']);
    },
  );
});
