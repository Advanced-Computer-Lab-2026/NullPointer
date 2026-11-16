import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdvisorManagementPage from '../src/pages/advisors/AdvisorManagementPage';
import { NotifyProvider } from '../src/ui';
import http from '../src/api/http';

// REQ-011, 012 and advisor assignments, on the UI kit; REQ-119: assigning is the action that notifies the advisor.

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const hana = { _id: 'a1', fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' };
const omar = { _id: 'a2', fullName: 'Omar Fathy', email: 'advisor2@guc.edu.eg' };
const nour = { _id: 's1', fullName: 'Nour Ibrahim', email: 'nour.ibrahim@student.guc.edu.eg', advisor: 'a1' };
const tarek = { _id: 's2', fullName: 'Tarek Wael', email: 'tarek.wael@student.guc.edu.eg', advisor: null };

let dropdown;
const renderPage = () =>
  render(
    <NotifyProvider>
      <MemoryRouter>
        <AdvisorManagementPage />
      </MemoryRouter>
    </NotifyProvider>,
  );
const rowOf = (name) => screen.getAllByText(name).map((el) => el.closest('tr')).find(Boolean);
const choose = async (label, option) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => {
  vi.clearAllMocks();
  dropdown = { students: [nour, tarek], advisors: [hana, omar] };
  http.get.mockImplementation((url) => {
    if (url === '/advisors/dropdown-data') return Promise.resolve({ data: { success: true, data: dropdown } });
    if (url === '/advisors/lookup') return Promise.resolve({ data: { advisor: { _id: 'a3', fullName: 'Salma Nabil', email: 'advisor3@guc.edu.eg' } } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  http.post.mockResolvedValue({ data: { success: true, message: 'Done on the server' } });
});
afterEach(cleanup);

describe('AdvisorManagementPage', () => {
  it('shows the assignments table with each student and advisor', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Advisor management' })).toBeTruthy();
    expect(within(rowOf('Nour Ibrahim')).getByText('Hana Adel (advisor1@guc.edu.eg)')).toBeTruthy();
    expect(within(rowOf('Tarek Wael')).getByText('Unassigned')).toBeTruthy();
    expect(within(rowOf('Tarek Wael')).queryByRole('button', { name: /unassign/i })).toBeNull();
    expect(screen.getByText('1 student has an advisor out of 2.')).toBeTruthy();
  });

  it('assigns a student and shows the server message, then reloads', async () => {
    http.post.mockResolvedValue({ data: { success: true, message: 'Advisor Omar Fathy assigned successfully' } });
    renderPage();
    await screen.findByText('Current assignments');
    await choose('Advising student', 'Tarek Wael (tarek.wael@student.guc.edu.eg)');
    await choose('Active advisor', 'Omar Fathy (advisor2@guc.edu.eg)');
    fireEvent.click(screen.getByRole('button', { name: 'Save assignment' }));

    expect(await screen.findByText('Advisor Omar Fathy assigned successfully')).toBeTruthy();
    expect(http.post).toHaveBeenCalledWith('/advisors/assign', {
      studentEmail: 'tarek.wael@student.guc.edu.eg',
      advisorEmail: 'advisor2@guc.edu.eg',
    });
    await waitFor(() => expect(http.get.mock.calls.filter(([u]) => u === '/advisors/dropdown-data')).toHaveLength(2));
  });

  it('says which field is missing instead of sending an incomplete assignment', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    fireEvent.click(screen.getByRole('button', { name: 'Save assignment' }));
    expect(await screen.findByText('Choose an advising student.')).toBeTruthy();
    expect(screen.getByText('Choose an active advisor.')).toBeTruthy();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('shows the server error when an assignment is refused', async () => {
    http.post.mockRejectedValue({ response: { data: { message: 'This student is already assigned to that advisor' } } });
    renderPage();
    await screen.findByText('Current assignments');
    await choose('Advising student', 'Nour Ibrahim (nour.ibrahim@student.guc.edu.eg)');
    await choose('Active advisor', 'Hana Adel (advisor1@guc.edu.eg)');
    fireEvent.click(screen.getByRole('button', { name: 'Save assignment' }));
    expect(await screen.findByText('This student is already assigned to that advisor')).toBeTruthy();
  });

  it('asks before unassigning, says what happens, and Cancel changes nothing', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    fireEvent.click(screen.getByRole('button', { name: 'Unassign Nour Ibrahim' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Unassign Nour Ibrahim?')).toBeTruthy();
    expect(within(dialog).getByText(/will have no advisor until you assign one again/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(http.post).not.toHaveBeenCalled();
  });

  it('unassigns after confirmation', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    fireEvent.click(screen.getByRole('button', { name: 'Unassign Nour Ibrahim' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unassign' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith('/advisors/remove', { studentEmail: 'nour.ibrahim@student.guc.edu.eg' }),
    );
    expect(await screen.findByText('Done on the server')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('looks the advisor up by email and adds them', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    const field = screen.getByLabelText('Advisor GUC email');
    fireEvent.change(field, { target: { value: 'advisor3@guc.edu.eg' } });
    fireEvent.blur(field);
    expect(await screen.findByText('Salma Nabil (advisor3@guc.edu.eg)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add advisor' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith('/advisors/add-system', { advisorEmail: 'advisor3@guc.edu.eg' }),
    );
    expect(await screen.findByText('Done on the server')).toBeTruthy();
  });

  it('checks the advisor email before adding', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    fireEvent.click(screen.getByRole('button', { name: 'Add advisor' }));
    expect(await screen.findByText('Enter the advisor GUC email.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Advisor GUC email'), { target: { value: 'someone@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add advisor' }));
    expect(await screen.findByText('Advisor emails end in @guc.edu.eg.')).toBeTruthy();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('asks before removing an advisor and says how many students become unassigned', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    await choose('Advisor to remove', 'Hana Adel (advisor1@guc.edu.eg)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove advisor' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove Hana Adel?')).toBeTruthy();
    expect(within(dialog).getByText(/1 assigned student becomes unassigned/)).toBeTruthy();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove advisor' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith('/advisors/remove-system', { advisorEmail: 'advisor1@guc.edu.eg' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks to choose an advisor before removing', async () => {
    renderPage();
    await screen.findByText('Current assignments');
    fireEvent.click(screen.getByRole('button', { name: 'Remove advisor' }));
    expect(await screen.findByText('Choose an advisor to remove.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows an error with a retry when the data cannot be loaded', async () => {
    http.get.mockRejectedValueOnce({ response: { data: { message: 'Could not load advisors' } } });
    renderPage();
    expect(await screen.findByText('Could not load advisors')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Current assignments')).toBeTruthy();
  });

  it('says when there are no advising students', async () => {
    dropdown = { students: [], advisors: [hana] };
    renderPage();
    expect(await screen.findByText('No advising students')).toBeTruthy();
  });
});
