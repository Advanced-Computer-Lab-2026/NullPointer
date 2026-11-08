// REQ-089: wallets with a short refund/payment history for a few advising students, so the wallet page has data.
// Sprint 1 has no refund or payment features yet, so `related` stays empty and `description` explains each row.
import { ROLES, WALLET_TRANSACTION_TYPES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';

const { CREDIT, DEBIT } = WALLET_TRANSACTION_TYPES;

// Each history is listed oldest first. Workbook prices: EGP 800 per new-course hour, 1,000 per repeated-course hour.
// Only non-probation students: probation students cannot receive extra hours, so they would never pay or be refunded.
const wallets = [
  {
    email: 'ahmed.hassan@student.guc.edu.eg',
    history: [
      {
        date: '2026-09-01T10:00:00Z',
        type: CREDIT,
        amount: 2400,
        description: 'Refund for cancelled extra-hours request (3 new-course hours)',
      },
      {
        date: '2026-09-15T12:30:00Z',
        type: DEBIT,
        amount: 1600,
        description: 'Payment for extra-hours request (2 new-course hours)',
      },
      {
        date: '2026-10-01T09:00:00Z',
        type: CREDIT,
        amount: 1000,
        description: 'Refund for cancelled extra-hours request (1 repeated-course hour)',
      },
    ],
  },
  {
    email: 'mostafa.adel@student.guc.edu.eg',
    history: [
      {
        date: '2026-09-05T11:00:00Z',
        type: CREDIT,
        amount: 2000,
        description: 'Refund for cancelled extra-hours request (2 repeated-course hours)',
      },
      {
        date: '2026-09-20T14:00:00Z',
        type: DEBIT,
        amount: 2000,
        description: 'Payment for extra-hours request (2 repeated-course hours)',
      },
    ],
  },
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    history: [
      {
        date: '2026-09-25T08:45:00Z',
        type: CREDIT,
        amount: 800,
        description: 'Refund for cancelled extra-hours request (1 new-course hour)',
      },
    ],
  },
];

export default async function seed() {
  let created = 0;

  for (const { email, history } of wallets) {
    const user = await User.findOne({ email });
    const student =
      user?.role === ROLES.ADVISING_STUDENT && (await Student.findOne({ user: user._id }));
    if (!student) {
      console.log(`  skipped ${email}: not an advising student with a profile`);
      continue;
    }

    const alreadySeeded =
      (await Wallet.exists({ student: student._id })) ||
      (await WalletTransaction.exists({ student: student._id }));
    if (alreadySeeded) continue;

    // Walk the history in order so every balanceAfter is calculated, never typed by hand.
    let balance = 0;
    const rows = history.map(({ date, type, amount, description }) => {
      balance += type === CREDIT ? amount : -amount;
      if (balance < 0) throw new Error(`Wallet seed for ${email} goes below zero`);
      return {
        student: student._id,
        type,
        amount,
        balanceAfter: balance,
        description,
        createdAt: new Date(date),
      };
    });

    await WalletTransaction.insertMany(rows);
    await Wallet.create({ student: student._id, balance });
    created += 1;
  }

  console.log(
    `  ${created} wallets created (${wallets.length - created} already existed or skipped)`,
  );
}
