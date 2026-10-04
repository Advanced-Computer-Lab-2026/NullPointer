import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TermsPage from '../src/pages/terms/TermsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import { AuthContext } from '../src/context/AuthContext';
import { createTerm, updateTerm } from '../src/api/terms';
import http from '../src/api/http';
import navItems from '../src/layouts/navItems';
import { emptyTermValues, isValidTermTimestamp, validateTermPayload } from '../src/utils/terms';

vi.mock('../src/api/http', () => ({
  default: { post: vi.fn(), patch: vi.fn() },
  // Surface the backend envelope through the shared helper boundary.
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
const values = { ...emptyTermValues(), academicYear: '2026/2027', season: 'Winter' };
for (const name of Object.keys(values).slice(2)) values[name] = '2026-10-04T23:59:59.123+03:00';
const saved = { ...values, _id: '64b000000000000000000016', termStart: '2026-10-04T20:59:59.123Z' };

// Reset HTTP responses and viewport-only browser functions between mounted screens.
beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  http.post.mockResolvedValue({ data: { data: { term: saved } } });
  http.patch.mockResolvedValue({ data: { data: { term: saved } } });
});
// Remove rendered screens so accessibility queries cannot match stale previous cases.
afterEach(cleanup);

// Populate actual MUI inputs, selecting a supported season through its popup.
function populate() {
  for (const [name, value] of Object.entries(values)) {
    if (name !== 'season')
      fireEvent.change(document.querySelector(`[name="${name}"]`), { target: { value } });
  }
  fireEvent.mouseDown(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: 'Winter' }));
}

describe('term input and API contract helpers', () => {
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
  // Empty submissions must expose all required input errors without a network mutation.
  it('shows required errors and blocks an empty creation', () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    expect(screen.getAllByText('This field is required.')).toHaveLength(8);
    expect(http.post).not.toHaveBeenCalled();
  });
  // Confirm MUI input values, full payload, returned record, and precision-preserving edit.
  it('creates and loads the last saved record for a selective update', async () => {
    render(<TermsPage />);
    populate();
    fireEvent.click(screen.getByRole('button', { name: 'Create academic term' }));
    await screen.findByText('Academic term created successfully.');
    expect(http.post).toHaveBeenCalledWith('/terms', values);
    fireEvent.click(screen.getByRole('button', { name: 'Edit this term' }));
    expect(document.querySelector('#term-id').value).toBe(saved._id);
    expect(document.querySelector('#term-termStart').value).toBe(saved.termStart);
    expect(document.querySelector('#term-termStart').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update advising deadline' }));
    fireEvent.change(document.querySelector('#term-advisingDeadline'), {
      target: { value: '2001-01-01T00:00:00Z' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    await screen.findByText('Academic term updated successfully.');
    expect(http.patch).toHaveBeenCalledWith(`/terms/${saved._id}`, {
      advisingDeadline: '2001-01-01T00:00:00Z',
    });
    expect(window.scrollTo).toHaveBeenCalled();
  });
  // Prevent empty updates and invalid targets while keeping unselected input controls disabled.
  it('validates no selected fields and an invalid target ID', () => {
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    expect(screen.getByText('Select at least one field to update.')).toBeDefined();
    expect(screen.getByText('Enter a 24-character hexadecimal term ID.')).toBeDefined();
    expect(http.patch).not.toHaveBeenCalled();
  });
  // Correcting an arbitrary target ID and returning to creation must clear stale validation.
  it('edits a target ID, shows patch errors and switches back to creation', async () => {
    http.patch.mockRejectedValue({ response: { data: { message: 'Academic term not found' } } });
    render(<TermsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Update term' }));
    fireEvent.change(document.querySelector('#term-id'), { target: { value: saved._id } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Update advising deadline' }));
    fireEvent.change(document.querySelector('#term-advisingDeadline'), {
      target: { value: values.advisingDeadline },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save selected changes' }));
    await screen.findByText('Academic term not found');
    expect(document.querySelector('#term-id').value).toBe(saved._id);
    fireEvent.click(screen.getByRole('button', { name: 'Create term' }));
    expect(screen.getByRole('button', { name: 'Create academic term' })).toBeDefined();
    expect(screen.queryByText('Academic term not found')).toBeNull();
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
