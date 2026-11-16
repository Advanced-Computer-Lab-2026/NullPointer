import { describe, it, expect, vi, beforeEach } from 'vitest';
import nodemailer from 'nodemailer';
import { sendEmail } from '../src/utils/sendEmail.js';
import { APP_NAME } from '../src/config/constants.js';

// Every email the server sends (OTP, advisor notices, the REQ-118 probation warning) carries the product name.

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn() } }));

const sendMail = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  nodemailer.createTransport.mockReturnValue({ sendMail });
  sendMail.mockResolvedValue({ messageId: 'm1' });
});

describe('sendEmail', () => {
  it('sends from the product name, never the old system name', async () => {
    await sendEmail({ to: 's1@student.guc.edu.eg', subject: 'Hi', text: 'Body' });
    const mail = sendMail.mock.calls[0][0];
    expect(mail.from.startsWith(`"${APP_NAME}" <`)).toBe(true);
    expect(mail.from).not.toContain('University Scheduling System');
    expect(mail).toMatchObject({ to: 's1@student.guc.edu.eg', subject: 'Hi', text: 'Body' });
  });

  it('passes a failure on to the caller', async () => {
    sendMail.mockRejectedValue(new Error('SMTP down'));
    await expect(sendEmail({ to: 'a@guc.edu.eg', subject: 'x', text: 'y' })).rejects.toThrow('SMTP down');
  });
});
