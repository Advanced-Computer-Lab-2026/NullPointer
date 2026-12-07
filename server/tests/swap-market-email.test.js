import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import { sendEmail } from '../src/utils/sendEmail.js';
import {
  emailMatchFound,
  emailSwapCompleted,
  matchFoundEmail,
  matchPageLink,
  swapCompletedEmail,
} from '../src/services/swapMarketEmail.service.js';

// Sprint 3, Smart Swap Marketplace: the "match found" (SM-04) and "swap completed" (SM-05) emails.

vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/utils/sendEmail.js', () => ({ sendEmail: vi.fn() }));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const MATCH_ID = id(0x800);
const U1 = id(0x901);
const U2 = id(0x902);

const chain = (value) => {
  const query = { select: () => query, lean: async () => value };
  return query;
};

const match = {
  _id: MATCH_ID,
  type: 'cycle3',
  members: [
    { user: U1, fromGroup: 1, toGroup: 7, rank: 1, autoAccepted: false },
    { user: U2, fromGroup: 7, toGroup: 3, rank: 2, autoAccepted: true },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('EMAIL_USER', 'wovn@example.com');
  User.find.mockReturnValue(
    chain([
      { _id: U1, email: 'a@student.guc.edu.eg', fullName: 'Sara Ali' },
      { _id: U2, email: 'b@student.guc.edu.eg', fullName: 'Omar Adel' },
    ]),
  );
  sendEmail.mockResolvedValue({ messageId: 'm1' });
});
afterEach(() => vi.unstubAllEnvs());

describe('swap marketplace email templates', () => {
  it('links to the match page of the student app', () => {
    expect(matchPageLink(MATCH_ID)).toBe(`http://localhost:5173/swap-market/matches/${MATCH_ID}`);
  });

  it('says which group, which choice and the deadline when a match is found', () => {
    const { subject, text } = matchFoundEmail({
      fullName: 'Sara Ali',
      toGroup: 7,
      rank: 1,
      type: 'cycle3',
      deadline: '8 Dec 2026, 15:30',
      autoAccepted: false,
      link: 'L',
    });
    expect(subject).toContain('a spot in group 7 is available');
    expect(text).toContain('A spot in group 7 (your #1 choice) is available');
    expect(text).toContain('double switch');
    expect(text).toContain('Confirm by 8 Dec 2026, 15:30');
    expect(text).toContain('L');
  });

  it('tells an auto-accepting student they are already confirmed', () => {
    const { text } = matchFoundEmail({
      toGroup: 3,
      rank: 2,
      type: 'direct',
      deadline: 'D',
      autoAccepted: true,
      link: 'L',
    });
    expect(text).toContain('already confirmed');
    expect(text).toContain('direct swap');
  });

  it('says the old and new group when the swap is completed', () => {
    const { subject, text } = swapCompletedEmail({ fromGroup: 1, toGroup: 7, rank: 1, link: 'L' });
    expect(subject).toContain('you are now in group 7');
    expect(text).toContain('from group 1 to group 7 (your #1 choice)');
  });
});

describe('sending the swap marketplace emails', () => {
  it('emails every member of a new match', async () => {
    const sent = await emailMatchFound(match, { deadline: '8 Dec 2026, 15:30' });
    expect(sent).toBe(2);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'a@student.guc.edu.eg',
        text: expect.stringContaining('group 7 (your #1 choice)'),
      }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'b@student.guc.edu.eg',
        text: expect.stringContaining('already confirmed'),
      }),
    );
  });

  it('emails every member once the swap is completed', async () => {
    expect(await emailSwapCompleted(match)).toBe(2);
  });

  it('never throws: a failed email is logged and the others still go out', async () => {
    sendEmail.mockRejectedValueOnce(new Error('SMTP down'));
    expect(await emailSwapCompleted(match)).toBe(1);
    User.find.mockImplementation(() => {
      throw new Error('db down');
    });
    expect(await emailSwapCompleted(match)).toBe(0);
  });

  it('sends nothing when email is not set up', async () => {
    vi.stubEnv('EMAIL_USER', '');
    expect(await emailMatchFound(match, { deadline: 'D' })).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
