import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import axios from 'axios';
import ForgotPassword from '../src/components/ForgotPassword';

// REQ-002, UI revamp: email, then the code in six boxes, then the new password with live rules, then "done".
vi.mock('axios', () => ({ default: { post: vi.fn() } }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
vi.mock('../src/layouts/ColorModeToggle', () => ({ default: () => null }));

function Login() {
  const location = useLocation();
  return <p data-testid="login">{`${location.state?.email}|${location.state?.message}`}</p>;
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/forgot-password']}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/login" element={<Login />} />
      </Routes>
    </MemoryRouter>,
  );

async function toCodeStep() {
  axios.post.mockResolvedValueOnce({ data: { message: 'sent' } });
  renderPage();
  fireEvent.change(screen.getByRole('textbox', { name: /GUC email/ }), {
    target: { value: 'nour@student.guc.edu.eg' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
  await screen.findByRole('heading', { name: 'Check your email' });
}

const typeCode = (code) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Digit 1' }), { target: { value: code } });

describe('Reset password', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the code and masks the address', async () => {
    await toCodeStep();
    expect(axios.post).toHaveBeenCalledWith('/api/auth/forgot-password', {
      email: 'nour@student.guc.edu.eg',
    });
    expect(screen.getByText(/n•+@student\.guc\.edu\.eg/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Send a new code in \d+s/ }).disabled).toBe(true);
  });

  it('spreads a pasted code over the six boxes and only continues with six digits', async () => {
    await toCodeStep();
    expect(screen.getByRole('button', { name: 'Continue' }).disabled).toBe(true);
    typeCode('48 29-16');
    expect(
      [1, 2, 3, 4, 5, 6].map((i) => screen.getByRole('textbox', { name: `Digit ${i}` }).value),
    ).toEqual(['4', '8', '2', '9', '1', '6']);
    expect(screen.getByRole('button', { name: 'Continue' }).disabled).toBe(false);
  });

  it('ticks the password rules and resets, then sends the user to log in with the email filled in', async () => {
    await toCodeStep();
    typeCode('482916');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const password = await screen.findByLabelText(/^New password/);
    fireEvent.change(password, { target: { value: 'abc12' } });
    expect(screen.getByRole('button', { name: 'Reset password' }).disabled).toBe(true);
    fireEvent.change(password, { target: { value: 'abc123' } });
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), {
      target: { value: 'abc123' },
    });
    axios.post.mockResolvedValueOnce({ data: { message: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    await screen.findByRole('heading', { name: 'Password changed' });
    expect(axios.post).toHaveBeenLastCalledWith('/api/auth/reset-password', {
      email: 'nour@student.guc.edu.eg',
      otp: '482916',
      newPassword: 'abc123',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect((await screen.findByTestId('login')).textContent).toMatch(
      /^nour@student\.guc\.edu\.eg\|/,
    );
  });

  it('goes back to the code when the server rejects it', async () => {
    await toCodeStep();
    typeCode('111111');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText(/^New password/), {
      target: { value: 'abc123' },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), {
      target: { value: 'abc123' },
    });
    axios.post.mockRejectedValueOnce({
      response: { data: { message: 'Invalid or expired OTP code' } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText(/That code is wrong or has expired/)).toBeTruthy();
  });
});
