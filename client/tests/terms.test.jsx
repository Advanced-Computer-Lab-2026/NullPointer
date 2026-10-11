import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TermsPage from '../src/pages/terms/TermsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import { AuthContext } from '../src/context/AuthContext';
import { createTerm, getTerms, updateTerm } from '../src/api/terms';
import http from '../src/api/http';
import navItems from '../src/layouts/navItems';
import {
  emptyTermValues, isValidTermTimestamp, termDateIssues, toIsoTermDate, toLocalTermDate,
  validateTermPayload,
} from '../src/utils/terms';

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  // Surface the backend envelope through the shared helper boundary.
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
const values = { ...emptyTermValues(), academicYear: '2026/2027', season: 'Winter' };
Object.assign(values, {
  termStart: '2026-10-04T20:00:00.000Z',
  termEnd: '2026-10-05T20:00:00.000Z',
  teachingStart: '2026-10-04T21:00:00.000Z',
  teachingEnd: '2026-10-05T19:00:00.000Z',
  advisingDeadline: '2026-10-04T19:00:00.000Z',
  swapDeadline: '2026-10-04T19:30:00.000Z',
});
const saved = { ...values, _id: '64b000000000000000000016' };

// Reset HTTP responses and viewport-only browser functions between mounted screens.
beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  http.get.mockResolvedValue({ data: { data: [saved], meta: { pages: 1 } } });
  http.post.mockResolvedValue({ data: { data: { term: saved } } });
  http.patch.mockResolvedValue({ data: { data: { term: saved } } });
});
// Remove rendered screens so accessibility queries cannot match stale previous cases.
afterEach(cleanup);

// Populate actual MUI inputs, selecting a supported season through its popup.
function populate() {
  for (const [name, value] of Object.entries(values)) {
    if (name !== 'season')
      fireEvent.change(document.querySelector(`[name="${name}"]`), { target: { value: name === 'academicYear' ? value : toLocalTermDate(value) } });
  }
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Season' }));
  fireEvent.click(screen.getByRole('option', { name: 'Winter' }));
}

describe('term input and API contract helpers', () => {
  it.each([
    ['termEnd', '2026-10-03T20:00:00Z', 'Term end must be after term start'],
    ['teachingEnd', '2026-10-04T20:00:00Z', 'Teaching end must be after teaching start'],
    ['teachingStart', '2026-10-03T20:00:00Z', 'Teaching must not start before the term starts'],
    ['teachingEnd', '2026-10-06T20:00:00Z', 'Teaching must not end after the term ends'],
    ['advisingDeadline', '2026-10-06T20:00:00Z', 'The advising deadline must not be after teaching ends'],
    ['swapDeadline', '2026-10-06T20:00:00Z', 'The swap deadline must not be after teaching ends'],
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
    expect(termDateIssues({
      termStart: '2026-10-04T20:00:00Z',
      termEnd: '2026-10-05T00:00:00Z',
      teachingStart: '2026-10-04T20:00:00Z',
      teachingEnd: '2026-10-05T00:00:00Z',
      advisingDeadline: '2026-10-03T00:00:00Z',
      swapDeadline: '2026-10-05T00:00:00Z',
    })).toEqual([]);
  });
  it('merges stored dates into update validation', () => {
    expect(validateTermPayload(
      { termEnd: '2026-10-03T20:00:00Z' },
      saved._id,
      { termStart: '2026-10-04T20:00:00Z' },
    )).toMatchObject({ termEnd: 'Term end must be after term start' });
    expect(validateTermPayload({ season: 'Spring' }, saved._id, saved)).not.toHaveProperty('termEnd');
  });
  // Preserve timezone precision while rejecting invalid calendar and missing timezone values.
  it.each([
    ['2024-02-29T23:59:59.123+03:00', true],
    ['2026-02-29T12:00:00Z', false],
    ['2026-04-31T12:00:00Z', false],
    ['2026-10-04T12:00:00', false],
    ['2026-10-04', false],
    ['2026-10-04T12:00:00-02:00', true],
  ])('validates timestamp %s', (value, expected) => {
    expect(isValidTermTimestamp(value)).toBe(expected);
  });
  // Validate identity, supported season, update selection and year progression.
  it('rejects bad year, season, blank date, empty patch and malformed ID', () => {
    expect(
      validateTermPayload({ academicYear: '2026/2028', season: 'Autumn', termStart: '' }),
    ).toHaveProperty('academicYear');
    expect(validateTermPayload({ season: 'Autumn' })).toHaveProperty('season');
    expect(validateTermPayload({ termStart: '' })).toHaveProperty('termStart');
    expect(validateTermPayload({ termStart: 'not-an-ISO-timestamp' })).toHaveProperty('termStart');
    expect(validateTermPayload({}, 'bad')).toHaveProperty('form');
    expect(validateTermPayload({}, 'bad')).toHaveProperty('termId');
    expect(validateTermPayload({ termEnd: '2001-01-01T00:00:00Z' }, saved._id)).toEqual({});
  });
  // Local picker conversion uses the selected date's offset and preserves stored precision.
  it('converts local picker values and rejects rolled calendar dates', () => {
    const instant = '2026-10-04T20:59:59.123Z';
    const local = toLocalTermDate(instant);
    expect(toIsoTermDate(local, instant)).toBe(instant);
    expect(toIsoTermDate(local)).toBe(instant);
    expect(toIsoTermDate('')).toBe('');
    expect(toLocalTermDate('')).toBe('');
    expect(() => toIsoTermDate('2026-02-29T12:00')).toThrow();
    expect(() => toIsoTermDate('not a date')).toThrow();
  });
  // Equivalent picker serialization must preserve the later instant of a repeated DST hour.
  it('preserves folded instants and rejects DST gaps using a date-specific timezone', () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const folded = '2026-11-01T06:30:00.000Z';
      expect(toLocalTermDate(folded)).toBe('2026-11-01T01:30:00.000');
      expect(toIsoTermDate('2026-11-01T01:30', folded)).toBe(folded);
      expect(toIsoTermDate('2026-11-01T01:30:00', folded)).toBe(folded);
      expect(() => toIsoTermDate('2026-03-08T02:30')).toThrow('does not exist');
      expect(toIsoTermDate('2026-01-01T12:00')).toBe('2026-01-01T17:00:00.000Z');
      expect(toIsoTermDate('2026-07-01T12:00')).toBe('2026-07-01T16:00:00.000Z');
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });
  // Terms beyond the first page must also appear in the selector's backing list.
  it('loads every backend page', async () => {
    const second = { ...saved, _id: '64b000000000000000000017' };
    http.get.mockResolvedValueOnce({ data: { data: [saved], meta: { pages: 2 } } })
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

describe('actual rendered term form interactions with mocked HTTP', () => {
  // An initial lookup started before two saves must not remove either newly created record.
  it('retains all locally saved terms when a stale list request finishes', async () => {
    let resolveList;
    http.get.mockReturnValue(new Promise((resolve) => { resolveList = resolve; }));
    const second = { ...saved, _id: '64b000000000000000000017', season: 'Spring' };
    http.post.mockResolvedValueOnce({ data: { data: { term: saved } } })
      .mockResolvedValueOnce({ data: { data: { term: second } } });
    render(<TermsPage />);
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    await screen.findByText('Academic term created successfully.');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Season' }));
    fireEvent.click(screen.getByRole('option', { name: 'Spring' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
    await screen.findByText('Academic term created successfully.');
    await act(async () => { resolveList({ data: { data: [], meta: { pages: 0 } } }); });
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    expect(screen.getByRole('option', { name: '2026/2027 - Winter' })).toBeDefined();
    expect(screen.getByRole('option', { name: '2026/2027 - Spring' })).toBeDefined();
  });
  // Empty submissions must expose all required input errors without a network mutation.
  it('shows required errors and blocks an empty creation', () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    expect(screen.getAllByText('This field is required.')).toHaveLength(8);
    expect(http.post).not.toHaveBeenCalled();
  });
  it('shows a local term-end ordering error and blocks creation', () => {
    render(<TermsPage />);
    populate();
    fireEvent.change(document.querySelector('#term-termEnd'), {
      target: { value: toLocalTermDate('2026-10-03T20:00:00Z') },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    expect(screen.getByText('Term end must be after term start')).toBeDefined();
    expect(http.post).not.toHaveBeenCalled();
  });
  // Confirm MUI input values, full payload, returned record, and precision-preserving edit.
  it('creates and loads the last saved record for a selective update', async () => {
    render(<TermsPage />);
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    await screen.findByText('Academic term created successfully.');
    expect(http.post).toHaveBeenCalledWith('/terms', Object.fromEntries(Object.entries(values).map(([name, value]) => [name, name === 'academicYear' || name === 'season' ? value : new Date(value).toISOString()])));
    fireEvent.click(screen.getByRole('button', { name: 'Edit this term' }));
    expect(document.querySelector('#term-id').value).toBe(saved._id);
    expect(document.querySelector('#term-termStart').value).toBe(toLocalTermDate(saved.termStart).slice(0, 16));
    expect(document.querySelector('#term-termStart').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update advising deadline' }));
    fireEvent.change(document.querySelector('#term-advisingDeadline'), {
      target: { value: toLocalTermDate('2001-01-01T00:00:00Z') },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    await screen.findByText('Academic term updated successfully.');
    expect(http.patch).toHaveBeenCalledWith(`/terms/${saved._id}`, {
      advisingDeadline: '2001-01-01T00:00:00.000Z',
    });
    expect(window.scrollTo).toHaveBeenCalled();
  });
  // The fetched selector prefills the record and requires an explicit field selection.
  it('loads a term from the dropdown and rejects an empty update', async () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    expect(document.querySelector('#term-id').value).toBe(saved._id);
    expect(document.querySelector('#term-id').readOnly).toBe(true);
    expect(document.querySelector('#term-termStart').value).toBe(toLocalTermDate(saved.termStart).slice(0, 16));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    expect(screen.getByText('Select at least one field to update.')).toBeDefined();
    expect(http.patch).not.toHaveBeenCalled();
  });
  it('checks selected update dates against the stored term and blocks invalid updates', async () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update term end' }));
    fireEvent.change(document.querySelector('#term-termEnd'), {
      target: { value: toLocalTermDate('2026-10-03T20:00:00Z') },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    expect(screen.getByText('Term end must be after term start')).toBeDefined();
    expect(http.patch).not.toHaveBeenCalled();
  });
  // Server failures retain the selected target and local drafts.
  it('shows patch errors and switches back to creation', async () => {
    http.patch.mockRejectedValue({ response: { data: { message: 'Academic term not found' } } });
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update advising deadline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    await screen.findByText('Academic term not found');
    expect(document.querySelector('#term-id').value).toBe(saved._id);
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    expect(screen.queryByText('Academic term not found')).toBeNull();
  });
  it('shows server date validation beside the affected field', async () => {
    http.patch.mockRejectedValue({
      response: {
        data: {
          message: 'Validation failed',
          details: [{ path: 'teachingEnd', message: 'Teaching end is invalid' }],
        },
      },
    });
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update teaching end' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    expect(await screen.findByText('Teaching end is invalid')).toBeDefined();
    expect(document.querySelector('#term-teachingEnd').getAttribute('aria-invalid')).toBe('true');
  });
  it('shows a concurrent-update conflict in the feedback area', async () => {
    http.patch.mockRejectedValue({
      response: { data: { message: 'This term was changed by someone else. Reload it and try again.' } },
    });
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update season' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    expect(await screen.findByText('This term was changed by someone else. Reload it and try again.')).toBeDefined();
  });
  // Retrieval errors offer retry and never require a direct API call.
  it('retries a failed list and reports an empty list', async () => {
    http.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: { data: [], meta: { pages: 0 } } });
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await screen.findByText('Could not load terms: Network error');
    expect(screen.getByRole('button', { name: 'Save selected changes' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('No academic terms yet. Create a term first.');
  });
  // Failed clipboard access selects the visible ID for keyboard copying.
  it('offers a copy fallback for the selected ID', async () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Select academic term' }).getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select academic term' }));
    fireEvent.click(screen.getByRole('option', { name: '2026/2027 - Winter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy term ID' }));
    await screen.findByText('Copy unavailable. The term ID is selected; use your copy shortcut.');
    expect(document.querySelector('#term-id').selectionEnd).toBe(24);
  });
  // Slow requests must disable mutation and mode controls, preventing duplicate submissions.
  it('shows loading and locks input until the request resolves', async () => {
    let resolveRequest;
    http.post.mockReturnValue(
      new Promise(
        // Allow the test to observe the pending request before releasing its server response.
        (resolve) => {
          resolveRequest = resolve;
        },
      ),
    );
    render(<TermsPage />);
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    expect(screen.getByRole('button', { name: 'Saving...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Update term' }).disabled).toBe(true);
    expect(document.querySelector('#term-academicYear').disabled).toBe(true);
    expect(document.querySelector('form').getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      resolveRequest({ data: { data: { term: saved } } });
    });
    expect(screen.getByRole('button', { name: 'Create academic term' }).disabled).toBe(false);
  });
  // Backend validation, duplicates, missing terms and network failures must retain input drafts.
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
    render(<TermsPage />);
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    await screen.findByText(message);
    expect(document.querySelector('#term-academicYear').value).toBe(values.academicYear);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create academic term' }).disabled).toBe(false),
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
