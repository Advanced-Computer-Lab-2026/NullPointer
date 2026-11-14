import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import BachelorProjectPage from '../src/pages/bachelorProjects/BachelorProjectPage.jsx';
import { createBachelorProject, getBachelorProject } from '../src/api/bachelorProjects.js';

const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('../src/api/bachelorProjects.js', () => ({
  getBachelorProject: vi.fn(),
  createBachelorProject: vi.fn(),
}));
vi.mock('../src/api/http.js', () => ({ getErrorMessage: (err) => err.message }));
// Simple stand-ins for the UI kit, so the test checks the page's own behaviour
vi.mock('../src/ui', () => ({
  PageContainer: ({ children }) => <div>{children}</div>,
  PageHeader: ({ title, description }) => (
    <header>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  ),
  SectionCard: ({ title, description, children }) => (
    <section>
      {title && <h2>{title}</h2>}
      {description && <p>{description}</p>}
      {children}
    </section>
  ),
  DetailsList: ({ items }) => (
    <dl>
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  ),
  InlineAlert: ({ title, children }) => (
    <div role="alert">
      {title && <strong>{title}</strong>}
      {children}
    </div>
  ),
  ConfirmDialog: ({ open, title, confirmLabel, onConfirm }) =>
    open ? (
      <div>
        <p>{title}</p>
        <button onClick={onConfirm}>{confirmLabel}</button>
      </div>
    ) : null,
  useNotify: () => notify,
  ErrorState: ({ message, onRetry }) => (
    <div role="alert">
      {message}
      <button onClick={onRetry}>Retry</button>
    </div>
  ),
  LoadingState: () => <p>Loading</p>,
  StatusChip: ({ status }) => <span>{status}</span>,
}));

const ELIGIBLE = {
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  eligibility: { eligible: true, reasons: [] },
  project: null,
  optionsMessage: null,
  courseOptions: [
    { id: 'c1', code: 'CSEN 701', name: 'Software Engineering', hours: 6, group: 'core' },
    { id: 'c2', code: 'CSEN 501', name: 'Operating Systems', hours: 6, group: 'core' },
    { id: 'c3', code: 'CSEN 601', name: 'Database Systems', hours: 6, group: 'core' },
    { id: 'h1', code: 'DE 101', name: 'German 1', hours: 4, group: 'humanities' },
  ],
};

const findStudent = (data) => {
  getBachelorProject.mockResolvedValueOnce(data);
  render(<BachelorProjectPage />);
  fireEvent.change(screen.getByLabelText(/student id/i), { target: { value: '64-10001' } });
  fireEvent.click(screen.getByRole('button', { name: /find student/i }));
};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('BachelorProjectPage (REQ-060)', () => {
  it('shows why a student is not eligible and offers no form', async () => {
    findStudent({
      ...ELIGIBLE,
      eligibility: { eligible: false, reasons: ['English courses not passed: AS 102'] },
      courseOptions: [],
    });
    expect(await screen.findByText('English courses not passed: AS 102')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add bachelor project/i })).toBeNull();
  });

  it('stops at two core courses', async () => {
    findStudent(ELIGIBLE);
    const third = await screen.findByLabelText(/CSEN 601/);
    fireEvent.click(screen.getByLabelText(/CSEN 701/));
    fireEvent.click(screen.getByLabelText(/CSEN 501/));
    expect(third.disabled).toBe(true);
    expect(screen.getByLabelText(/DE 101/).disabled).toBe(false);
  });

  it('adds the project with the chosen courses after confirmation', async () => {
    createBachelorProject.mockResolvedValue({ id: 'p1' });
    findStudent(ELIGIBLE);
    getBachelorProject.mockResolvedValueOnce({
      ...ELIGIBLE,
      courseOptions: [],
      project: { id: 'p1', season: 'Winter', term: null, courses: [{ courseCode: 'CSEN 701', group: 'core' }], extraHours: { status: 'pending', settlementStatus: null } },
    });
    fireEvent.click(await screen.findByLabelText(/CSEN 701/));
    fireEvent.click(screen.getByLabelText(/DE 101/));
    fireEvent.click(screen.getByRole('button', { name: /add bachelor project/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));

    await waitFor(() =>
      expect(createBachelorProject).toHaveBeenCalledWith({
        studentId: '64-10001',
        season: 'Winter',
        courseIds: ['c1', 'h1'],
      }),
    );
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Bachelor project added'));
    expect(await screen.findByText('This student already has a bachelor project.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add bachelor project/i })).toBeNull();
  });

  it('shows an existing project and no form', async () => {
    findStudent({
      ...ELIGIBLE,
      courseOptions: [],
      project: { id: 'p1', season: 'Spring', term: null, courses: [], extraHours: null },
    });
    expect(await screen.findByText('This student already has a bachelor project.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add bachelor project/i })).toBeNull();
  });

  it('keeps the form and explains when a season has no term', async () => {
    findStudent({
      ...ELIGIBLE,
      courseOptions: [],
      optionsMessage: 'No Spring term has been set up yet, so extra courses cannot be picked for Spring.',
    });
    expect(await screen.findByText(/No Spring term has been set up yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /add bachelor project/i })).toBeTruthy();
  });

  it('keeps the form when changing the season fails', async () => {
    findStudent(ELIGIBLE);
    await screen.findByLabelText(/CSEN 701/);
    getBachelorProject.mockRejectedValueOnce(new Error('Could not load courses for Spring'));
    fireEvent.mouseDown(screen.getByLabelText(/taken in/i));
    fireEvent.click(await screen.findByRole('option', { name: 'Spring' }));
    expect(await screen.findByText('Could not load courses for Spring')).toBeTruthy();
    expect(screen.getByRole('button', { name: /add bachelor project/i })).toBeTruthy();
  });

  it('goes back to the student ID field when Cancel is pressed', async () => {
    findStudent(ELIGIBLE);
    await screen.findByLabelText(/CSEN 701/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: /add bachelor project/i })).toBeNull();
    expect(screen.getByLabelText(/student id/i)).toBeTruthy();
  });

  it('shows an error with Retry when the lookup fails, and retries it', async () => {
    getBachelorProject.mockRejectedValueOnce(new Error('Could not load the student'));
    render(<BachelorProjectPage />);
    fireEvent.change(screen.getByLabelText(/student id/i), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: /find student/i }));
    expect(await screen.findByText(/Could not load the student/)).toBeTruthy();
    getBachelorProject.mockResolvedValueOnce(ELIGIBLE);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText(/CSEN 701/)).toBeTruthy();
  });

  // The bachelor term holds only the project's courses, so a draft that already has courses blocks the project
  it('warns about a draft that already has courses and does not let the project be added', async () => {
    findStudent({
      ...ELIGIBLE,
      draftMessage: 'The Spring 2026/2027 draft already holds CSEN 501. Remove them from the draft first.',
    });
    expect(await screen.findByText(/draft already holds CSEN 501/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /add bachelor project/i }).disabled).toBe(true);
  });

  it('shows where the extra-hours request stands: its settlement once approved, otherwise its decision', async () => {
    const project = { id: 'p1', season: 'Spring', term: null, courses: [{ courseCode: 'CSEN 701', group: 'core' }] };
    findStudent({
      ...ELIGIBLE,
      courseOptions: [],
      project: { ...project, extraHours: { status: 'approved', settlementStatus: 'awaiting_payment_choice' } },
    });
    expect(await screen.findByText('awaiting_payment_choice')).toBeTruthy();
    cleanup();
    findStudent({ ...ELIGIBLE, courseOptions: [], project: { ...project, extraHours: { status: 'pending', settlementStatus: null } } });
    expect(await screen.findByText('pending')).toBeTruthy();
  });
});