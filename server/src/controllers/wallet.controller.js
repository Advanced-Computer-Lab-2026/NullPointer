import { asyncHandler } from '../utils/asyncHandler.js';
import * as walletService from '../services/wallet.service.js';

// REQ-089: works on req.user only, never on an id from the request, so a student sees only their own wallet.
export const getMyWallet = asyncHandler(async (req, res) => {
  const wallet = await walletService.getMyWallet(req.user._id);
  res.json({ success: true, data: wallet });
});
