// REQ-097: payment and deferred-charge records for Eslam's settled extra-hours demos (11-extraHours-demo.seed.js),
// so the student's payment history page has data. This seed creates no requests: it only adds the FinancialRecord
// that the settlement flow (REQ-090 to 094) would have written, and for the wallet payment the wallet movement.
// Owner: Omar Ahmed. Safe to run twice: a request that already has a FinancialRecord is skipped.
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import { runInTransaction } from '../src/utils/transaction.js';

const TERM = { academicYear: '2026/2027', season: 'Winter' }; // 04-terms.seed.js
const DAY = 24 * 60 * 60 * 1000;

// The two settled demos of seed 11: Ziad paid now from his wallet, Kareem deferred to the next installment.
const demos = [
  {
    email: 'ziad.emad@student.guc.edu.eg',
    settlement: SETTLEMENT_STATUS.PAID,
    record: {
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.WALLET,
      status: FINANCIAL_RECORD_STATUS.PAID,
      transactionRef: 'WAL-SEED-0001',
    },
  },
  {
    email: 'kareem.tamer@student.guc.edu.eg',
    settlement: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
    record: {
      option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      method: null,
      status: FINANCIAL_RECORD_STATUS.DEFERRED,
      deferredChargeRef: 'DEF-SEED-0001',
      installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
    },
  },
];

// A wallet payment needs money in the wallet: a refund arrives two days earlier, then the payment takes it out.
// Every balanceAfter is calculated from the wallet's current balance, never typed by hand.
async function payFromWallet(student, record, settledAt, session) {
  const wallet =
    (await Wallet.findOne({ student: student._id }, null, { session })) ??
    new Wallet({ student: student._id, balance: 0 });
  const rows = [];
  if (wallet.balance < record.amount) {
    const refund = record.amount - wallet.balance;
    wallet.balance += refund;
    rows.push({
      student: student._id,
      type: WALLET_TRANSACTION_TYPES.CREDIT,
      amount: refund,
      balanceAfter: wallet.balance,
      description: 'Refund for cancelled extra-hours request',
      createdAt: new Date(settledAt.getTime() - 2 * DAY),
    });
  }
  wallet.balance -= record.amount;
  rows.push({
    student: student._id,
    type: WALLET_TRANSACTION_TYPES.DEBIT,
    amount: record.amount,
    balanceAfter: wallet.balance,
    description: 'Payment for extra-hours request',
    related: { kind: 'FinancialRecord', id: record._id },
    createdAt: settledAt,
  });
  await WalletTransaction.insertMany(rows, { session });
  await wallet.save({ session });
}

export default async function seed() {
  const term = await Term.findOne(TERM);
  if (!term) {
    console.log('  skipped: the Winter 2026/2027 term is needed first');
    return;
  }

  let created = 0;
  for (const demo of demos) {
    const user = await User.findOne({ email: demo.email });
    const student = user && (await Student.findOne({ user: user._id }).lean());
    const request =
      student &&
      (await ExtraHoursRequest.findOne({
        student: student._id,
        term: term._id,
        status: EXTRA_HOURS_DECISION.APPROVED,
        'settlement.status': demo.settlement,
      }));
    if (!request) {
      console.log(`  skipped ${demo.email}: run 11-extraHours-demo.seed.js first`);
      continue;
    }
    if (await FinancialRecord.exists({ request: request._id })) continue;

    // The record is dated when the request was settled (the settlement entry of its history).
    const settledAt =
      request.history.findLast((entry) => entry.status === demo.settlement)?.at ?? new Date();
    const record = new FinancialRecord({
      ...demo.record,
      student: student._id,
      request: request._id,
      amount: request.totalCost,
      paidAt: demo.record.status === FINANCIAL_RECORD_STATUS.PAID ? settledAt : null,
      createdAt: settledAt,
    });

    await runInTransaction(async (session) => {
      await record.save({ session });
      if (demo.record.method === PAYMENT_METHODS.WALLET)
        await payFromWallet(student, record, settledAt, session);
      request.settlement.financialRecord = record._id;
      await request.save({ session });
    });
    created += 1;
  }
  console.log(`  ${created} extra-hours financial records created`);
}
