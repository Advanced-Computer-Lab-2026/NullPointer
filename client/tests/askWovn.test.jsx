import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AskWovnPage from '../src/pages/askWovn/AskWovnPage';
import { askWovn } from '../src/api/askWovn';

const auth = vi.hoisted(() => ({ role: 'advisor', id: 'user-1' }));

vi.mock('../src/api/askWovn', () => ({ askWovn: vi.fn() }));
vi.mock('../src/api/http', () => ({ default: {}, getErrorMessage: (err) => err.message }));
vi.mock('../src/hooks/useAuth', () => ({
  default: () => ({ user: { id: auth.id, role: auth.role } }),
}));

const renderPage = () =>
  render(
    <MemoryRouter>
      <AskWovnPage />
    </MemoryRouter>,
  );

describe('Ask Wovn page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    auth.role = 'advisor';
    auth.id = 'user-1';
  });

  it('suggests questions for the role', () => {
    renderPage();
    expect(
      screen.getByRole('button', { name: 'Which of my students are blocked on payment?' }),
    ).toBeTruthy();
  });

  it('keeps Send disabled until there is a question', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /send/i }).disabled).toBe(true);
  });

  it('sends a typed question and shows the answer with a link to its page', async () => {
    askWovn.mockResolvedValue({
      answer: 'Two students are blocked.\n\nSources: [Open page](/advising-students)',
      sources: ['/advising-students'],
    });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Who is blocked?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));

    expect(await screen.findByText('Two students are blocked.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledWith('Who is blocked?');
    expect(screen.queryByText(/Sources:/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Advising students' }).getAttribute('href')).toBe(
      '/advising-students',
    );
  });

  it('sends a suggestion when it is clicked', async () => {
    askWovn.mockResolvedValue({ answer: 'Nothing is waiting.', sources: [] });
    auth.role = 'coordinator';
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: "What's waiting for me today?" }));
    expect(await screen.findByText('Nothing is waiting.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledWith("What's waiting for me today?");
  });

  it('shows the error when the assistant is unavailable', async () => {
    askWovn.mockRejectedValue(new Error('The assistant is unavailable'));
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Anything?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));
    expect(await screen.findByText('The assistant is unavailable')).toBeTruthy();
  });

  it('keeps the conversation when the user leaves the page and comes back', async () => {
    askWovn.mockResolvedValue({ answer: 'Two students are blocked.', sources: [] });
    const first = renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: 'Which of my students are blocked on payment?' }),
    );
    expect(await screen.findByText('Two students are blocked.')).toBeTruthy();
    first.unmount();

    renderPage();
    expect(screen.getByText('Two students are blocked.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledTimes(1);
  });

  it('does not show one user the conversation of another', async () => {
    askWovn.mockResolvedValue({ answer: 'Two students are blocked.', sources: [] });
    const first = renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: 'Which of my students are blocked on payment?' }),
    );
    expect(await screen.findByText('Two students are blocked.')).toBeTruthy();
    first.unmount();

    auth.id = 'user-2';
    renderPage();
    expect(screen.queryByText('Two students are blocked.')).toBeNull();
  });
});
