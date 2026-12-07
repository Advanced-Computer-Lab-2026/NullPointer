import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  runSwapMatchingSchema,
  swapMarketTermQuerySchema,
  swapMatchesQuerySchema,
} from '../middleware/swapMarket.validation.js';
import * as adminController from '../controllers/swapMarketAdmin.controller.js';

// Mounted automatically at /api/swap-market (Sprint 3, Smart Swap Marketplace). Owners: Khalid (coordinator routes
// below) and his feature partner (the student routes: entries and matches, SM-01, 02, 04, 07). Both add to this file.
const router = Router();

router.get('/terms', authenticate, authorize(ROLES.COORDINATOR), adminController.listTerms); // SM-08

router.get(
  '/overview',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(swapMarketTermQuerySchema, 'query'),
  adminController.getOverview,
); // SM-08

router.get(
  '/matches',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(swapMatchesQuerySchema, 'query'),
  adminController.listMatches,
); // SM-08

router.post(
  '/run',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(runSwapMatchingSchema),
  adminController.runMatchingNow,
); // SM-08

export default router;
