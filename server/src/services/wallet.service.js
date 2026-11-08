import Student from '../models/Student.js';
import Wallet from '../models/Wallet.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-089: the logged-in advising student's wallet balance and transaction history.
export const getMyWallet = async (userId) => {
  const student = await Student.findOne({ user: userId });
  if (!student) throw ApiError.notFound('Student profile not found');

  const wallet = await Wallet.findOne({ student: student._id });
  const transactions = await WalletTransaction.find({ student: student._id }).sort({
    createdAt: -1,
  });

  return { balance: wallet ? wallet.balance : 0, transactions };
};
