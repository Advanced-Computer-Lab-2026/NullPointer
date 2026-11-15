import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../src/config/constants.js';
import {
  addCardAttempts,
  addWalletCredits,
  walletCredits,
} from '../seeds/15-extra-hours-settlement-demo.seed.js';

// Seed 15, REQ-091 test data: the wallet refund that lets "Pay from wallet" be tried. Models are mocked.

vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { exists: vi.fn(), create: vi.fn() },
}));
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

describe('seed 15: a declined card payment for showing "Retry card payment" (REQ-093)', () => {
  const TERM = { _id: new mongoose.Types.ObjectId() };
  const REQUEST_ID = new mongoose.Types.ObjectId();
  const USER_ID = new mongoose.Types.ObjectId();
  const approvedAt = new Date('2026-10-03T09:00:00Z');

  beforeEach(() => {
    User.findOne.mockResolvedValue({ _id: USER_ID });
    FinancialRecord.exists.mockResolvedValue(null);
    FinancialRecord.create.mockResolvedValue([{}]);
    ExtraHoursRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
    ExtraHoursRequest.findOne.mockReturnValue({
      lean: async () => ({
        _id: REQUEST_ID,
        totalCost: 2400,
        history: [{ status: EXTRA_HOURS_DECISION.APPROVED, at: approvedAt }],
      }),
    });
  });

  it("records a failed card payment on Tarek's approved request, which stays awaiting payment", async () => {
    expect(await addCardAttempts(TERM)).toBe(1);
    expect(ExtraHoursRequest.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      term: TERM._id,
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    });
    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record).toEqual({
      student: STUDENT_ID,
      request: REQUEST_ID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      amount: 2400,
      status: FINANCIAL_RECORD_STATUS.FAILED,
      transactionRef: 'pi_SEED_DECLINED_0001',
      failureReason: 'Your card was declined.',
      createdAt: new Date('2026-10-03T10:00:00Z'),
    });
    const [filter, update] = ExtraHoursRequest.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: REQUEST_ID });
    // only a history entry: the settlement status is never changed
    expect(Object.keys(update)).toEqual(['$push']);
    expect(update.$push.history).toMatchObject({
      status: FINANCIAL_RECORD_STATUS.FAILED,
      by: USER_ID,
    });
  });

  it('is safe to run twice: an attempt already recorded is not added again', async () => {
    FinancialRecord.exists.mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
    expect(await addCardAttempts(TERM)).toBe(0);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.updateOne).not.toHaveBeenCalled();
  });

  it('skips the attempt when the approved request is missing or already settled', async () => {
    ExtraHoursRequest.findOne.mockReturnValue({ lean: async () => null });
    expect(await addCardAttempts(TERM)).toBe(0);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
  });
});
