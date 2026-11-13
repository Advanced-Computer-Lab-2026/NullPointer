import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import { WALLET_TRANSACTION_TYPES } from '../src/config/constants.js';
import { addWalletCredits, walletCredits } from '../seeds/15-extra-hours-settlement-demo.seed.js';

// Seed 15, REQ-091 test data: the wallet refund that lets "Pay from wallet" be tried. Models are mocked.

vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/FinancialRecord.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Wallet.js', () => {
  // `new Wallet(...)` for a student without a wallet, plus the static findOne
  const Wallet = vi.fn(function Wallet(doc) {
    Object.assign(this, doc);
    this.save = vi.fn();
  });
  Wallet.findOne = vi.fn();
  return { default: Wallet };
});
vi.mock('../src/models/WalletTransaction.js', () => ({
  default: { exists: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const STUDENT_ID = new mongoose.Types.ObjectId();
const MARIAM = walletCredits[0];

beforeEach(() => {
  vi.clearAllMocks();
  User.findOne.mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
  Student.findOne.mockReturnValue({ lean: async () => ({ _id: STUDENT_ID }) });
  WalletTransaction.exists.mockResolvedValue(null);
  WalletTransaction.create.mockResolvedValue([{}]);
});

describe('seed 15: wallet credit for trying "Pay from wallet" (REQ-091)', () => {
  it('gives Mariam enough for her EGP 2,400 request on top of her EGP 800', () => {
    expect(MARIAM.email).toBe('mariam.khaled@student.guc.edu.eg');
    expect(800 + MARIAM.amount).toBeGreaterThanOrEqual(2400);
  });

  it('adds the refund as a credit and keeps balance and balanceAfter in step', async () => {
    const wallet = { student: STUDENT_ID, balance: 800, save: vi.fn() };
    Wallet.findOne.mockResolvedValue(wallet);

    expect(await addWalletCredits()).toBe(1);
    expect(WalletTransaction.exists).toHaveBeenCalledWith({
      student: STUDENT_ID,
      type: WALLET_TRANSACTION_TYPES.CREDIT,
      amount: 2000,
      description: MARIAM.description,
    });
    const [[row]] = WalletTransaction.create.mock.calls[0];
    expect(row).toMatchObject({
      student: STUDENT_ID,
      type: WALLET_TRANSACTION_TYPES.CREDIT,
      amount: 2000,
      balanceAfter: 2800,
      description: MARIAM.description,
    });
    expect(wallet.balance).toBe(2800);
    expect(wallet.save).toHaveBeenCalled();
  });

  it('is safe to run twice: an existing credit is not added again', async () => {
    WalletTransaction.exists.mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
    expect(await addWalletCredits()).toBe(0);
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(Wallet.findOne).not.toHaveBeenCalled();
  });

  it('creates the wallet when the student has none yet', async () => {
    Wallet.findOne.mockResolvedValue(null);
    expect(await addWalletCredits()).toBe(1);
    const [[row]] = WalletTransaction.create.mock.calls[0];
    expect(row.balanceAfter).toBe(2000);
    const created = Wallet.mock.instances[0];
    expect(created.balance).toBe(2000);
    expect(created.save).toHaveBeenCalled();
  });

  it('skips a student who does not exist', async () => {
    User.findOne.mockResolvedValue(null);
    expect(await addWalletCredits()).toBe(0);
    expect(WalletTransaction.create).not.toHaveBeenCalled();
  });
});
