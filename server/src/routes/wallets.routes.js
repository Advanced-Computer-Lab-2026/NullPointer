import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../config/constants.js';
import * as walletController from '../controllers/wallet.controller.js';

// Mounted automatically at /api/wallets. Only advising students have a wallet (REQ-089).
const router = Router();

router.get('/', authenticate, authorize(ROLES.ADVISING_STUDENT), walletController.getMyWallet); // REQ-089

export default router;
