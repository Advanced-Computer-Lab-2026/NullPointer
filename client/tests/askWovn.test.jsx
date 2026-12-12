import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AskWovnPage from '../src/pages/askWovn/AskWovnPage';
import { askWovn, confirmAskWovn } from '../src/api/askWovn';

const auth = vi.hoisted(() => ({ role: 'advisor', id: 'user-1' }));

vi.mock('../src/api/askWovn', () => ({ askWovn: vi.fn(), confirmAskWovn: vi.fn() }));
vi.mock('../src/api/http', () => ({ default: {}, getErrorMessage: (err) => err.message }));
vi.mock('../src/hooks/useAuth', () => ({
  default: () => ({ user: { id: auth.id, role: auth.role } }),
}));

const renderPage = () => {
  const page = render(
    <MemoryRouter>
      <AskWovnPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Ask Wovn chat' }));
  return page;
};

function BackgroundPage() {
  const location = useLocation();
  return <div data-testid="background-page">{location.pathname}</div>;
}

describe('Ask Wovn page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    auth.role = 'advisor';
    auth.id = 'user-1';
  });

  it('resizes only the desktop width by mouse and remembers it for this tab', async () => {
    const first = renderPage();
    const handle = screen.getByRole('separator', { name: 'Resize Ask Wovn chat width' });
    fireEvent.pointerDown(handle, { pointerType: 'mouse', button: 0, clientX: 400, pointerId: 1 });
    fireEvent.pointerMove(handle, { pointerType: 'mouse', clientX: 300, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerType: 'mouse', pointerId: 1 });
    await waitFor(() => expect(sessionStorage.getItem('ask-wovn:width')).toBe('468'));
    first.unmount();

    renderPage();
    const restoredHandle = screen.getByRole('separator', { name: 'Resize Ask Wovn chat width' });
    fireEvent.pointerDown(restoredHandle, {
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      pointerId: 2,
    });
    fireEvent.pointerMove(restoredHandle, { pointerType: 'mouse', clientX: 350, pointerId: 2 });
    fireEvent.pointerUp(restoredHandle, { pointerType: 'mouse', pointerId: 2 });
    await waitFor(() => expect(sessionStorage.getItem('ask-wovn:width')).toBe('518'));
  });

  it('shows one role suggestion as a light input hint', () => {
    renderPage();
    const hint = screen.getByRole('textbox', { name: 'Your question' }).getAttribute('placeholder');
    expect([
      'Which of my students are awaiting a payment choice?',
      'Find an advising student by name.',
      'What extra-hours requests can I see?',
      'Do I have new notifications?',
    ]).toContain(hint);
    expect(screen.queryByRole('button', { name: hint })).toBeNull();
  });

  it('lets Enter send the suggested question without typing', async () => {
    askWovn.mockResolvedValue({ answer: 'Here is your answer.', sources: [] });
    renderPage();
    const input = screen.getByRole('textbox', { name: 'Your question' });
    const hint = input.getAttribute('placeholder');
    expect(screen.getByRole('button', { name: /send/i }).disabled).toBe(false);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Here is your answer.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledWith(hint, []);
    expect(input.getAttribute('placeholder')).toBe('Ask Wovn a question');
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
    expect(askWovn).toHaveBeenCalledWith('Who is blocked?', []);
    expect(screen.queryByText(/Sources:/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Advising students' }).getAttribute('href')).toBe(
      '/advising-students',
    );
  });

  it('drops a saved blank assistant message from the next request history', async () => {
    sessionStorage.setItem(
      'ask-wovn:user-1',
      JSON.stringify([
        { id: 'old-user', from: 'user', text: 'Earlier question', at: 1 },
        { id: 'old-empty', from: 'assistant', text: '', at: 2 },
      ]),
    );
    askWovn.mockResolvedValue({ answer: 'Done.', sources: [] });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Try again' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(askWovn).toHaveBeenCalledWith('Try again', [
        { type: 'user', content: 'Earlier question' },
      ]),
    );
  });

  it('shows an error instead of saving an empty answer as chat history', async () => {
    askWovn
      .mockResolvedValueOnce({
        answer: '\n\nSources: [Open page](/offerings)',
        sources: ['/offerings'],
      })
      .mockResolvedValueOnce({ answer: 'Done.', sources: [] });
    renderPage();
    const input = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(input, { target: { value: 'First question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Ask Wovn returned an empty answer. Try again.')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'Second question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(askWovn).toHaveBeenLastCalledWith('Second question', [
        { type: 'user', content: 'First question' },
      ]),
    );
  });

  it('keeps the chat open when a source changes the background page', async () => {
    askWovn.mockResolvedValue({
      answer: 'Two students are blocked.',
      sources: ['/advising-students'],
    });
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<BackgroundPage />} />
          <Route path="/advising-students" element={<BackgroundPage />} />
        </Routes>
        <AskWovnPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Ask Wovn chat' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Who is blocked?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Advising students' }));
    expect(screen.getByTestId('background-page').textContent).toBe('/advising-students');
    expect(screen.getByText('Two students are blocked.')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Ask Wovn chat' })).toBeTruthy();
  });

  it('uses typed text instead of the suggestion', async () => {
    askWovn.mockResolvedValue({ answer: 'Nothing is waiting.', sources: [] });
    auth.role = 'coordinator';
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: "What's waiting for me today?" },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Nothing is waiting.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledWith("What's waiting for me today?", []);
  });

  it('labels the academic history source page', async () => {
    askWovn.mockResolvedValue({
      answer: 'One course is in progress.',
      sources: ['/academic-history'],
    });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'What courses are in progress?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('link', { name: 'Academic history' })).toBeTruthy();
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

  it('shows the trace reference when a chat request fails', async () => {
    const error = new Error('Ask Wovn is unavailable');
    error.response = { headers: { 'x-ask-wovn-trace-id': 'trace-123' } };
    askWovn.mockRejectedValue(error);
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'List courses' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Ask Wovn is unavailable Reference: trace-123')).toBeTruthy();
  });

  it('keeps the conversation when the user leaves the page and comes back', async () => {
    askWovn.mockResolvedValue({ answer: 'Two students are blocked.', sources: [] });
    const first = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Two students are blocked.')).toBeTruthy();
    first.unmount();

    renderPage();
    expect(screen.getByText('Two students are blocked.')).toBeTruthy();
    expect(askWovn).toHaveBeenCalledTimes(1);
  });

  it('includes the previous exchange when a question refers to that account', async () => {
    auth.role = 'administrator';
    askWovn
      .mockResolvedValueOnce({
        answer: 'One inactive account: Ziad Emad (ziad@example.test).',
        sources: ['/users'],
      })
      .mockResolvedValueOnce({ answer: 'Review reactivating Ziad Emad.', sources: ['/users'] });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'List all inactive accounts' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('One inactive account: Ziad Emad (ziad@example.test).'),
    ).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Reactivate that account' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Review reactivating Ziad Emad.')).toBeTruthy();
    expect(askWovn).toHaveBeenNthCalledWith(2, 'Reactivate that account', [
      { type: 'user', content: 'List all inactive accounts' },
      { type: 'assistant', content: 'One inactive account: Ziad Emad (ziad@example.test).' },
    ]);
  });

  it('does not show one user the conversation of another', async () => {
    askWovn.mockResolvedValue({ answer: 'Two students are blocked.', sources: [] });
    const first = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Two students are blocked.')).toBeTruthy();
    first.unmount();

    auth.id = 'user-2';
    renderPage();
    expect(screen.queryByText('Two students are blocked.')).toBeNull();
  });

  it('requires an explicit confirmation click for a proposed account change', async () => {
    auth.role = 'administrator';
    askWovn.mockResolvedValue({
      answer: 'I found the account. Review the change before it is made.',
      sources: ['/users'],
      confirmation: {
        token: 'opaque-token',
        summary: 'Deactivate Alex Example (alex@example.test). This blocks sign-in.',
        expiresAt: '2099-01-01T00:00:00Z',
      },
    });
    confirmAskWovn.mockResolvedValue({ answer: 'Account deactivated.', sources: ['/users'] });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Deactivate Alex Example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review change' }));
    expect(
      screen.getByText('Deactivate Alex Example (alex@example.test). This blocks sign-in.'),
    ).toBeTruthy();
    expect(confirmAskWovn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(confirmAskWovn).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }));
    expect(await screen.findByText('Account deactivated.')).toBeTruthy();
    expect(confirmAskWovn).toHaveBeenCalledExactlyOnceWith('opaque-token');
    expect(screen.queryByRole('button', { name: 'Review change' })).toBeNull();
  });

  it('discards an unconfirmed change when a new question is asked', async () => {
    auth.role = 'administrator';
    askWovn
      .mockResolvedValueOnce({
        answer: 'Review this change.',
        sources: [],
        confirmation: { token: 'old-token', summary: 'Deactivate Alex', expiresAt: '2099-01-01' },
      })
      .mockResolvedValueOnce({ answer: 'Here are the terms.', sources: [] });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Deactivate Alex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('button', { name: 'Review change' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'What terms are available?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Here are the terms.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review change' })).toBeNull();
    expect(confirmAskWovn).not.toHaveBeenCalled();
  });

  it('discards a proposal if the signed-in account changes without leaving the page', async () => {
    auth.role = 'administrator';
    askWovn.mockResolvedValue({
      answer: 'Review this change.',
      sources: [],
      confirmation: {
        token: 'account-one-token',
        summary: 'Deactivate Alex',
        expiresAt: '2099-01-01',
      },
    });
    const page = renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Deactivate Alex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('button', { name: 'Review change' })).toBeTruthy();

    auth.id = 'user-2';
    page.rerender(
      <MemoryRouter>
        <AskWovnPage />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Review change' })).toBeNull();
    expect(screen.queryByText('Review this change.')).toBeNull();
    expect(confirmAskWovn).not.toHaveBeenCalled();
  });

  it('shows a failed confirmation and requires a new proposal', async () => {
    auth.role = 'administrator';
    askWovn.mockResolvedValue({
      answer: 'Review this change.',
      sources: [],
      confirmation: { token: 'expired-token', summary: 'Deactivate Alex', expiresAt: '2099-01-01' },
    });
    confirmAskWovn.mockRejectedValue(new Error('This confirmation expired.'));
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Deactivate Alex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }));
    expect(
      await screen.findByText('This confirmation expired. Ask Wovn again to prepare a new change.'),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Review change' })).toBeNull());
  });
});
