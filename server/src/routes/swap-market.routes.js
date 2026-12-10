import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createSwapEntrySchema,
  declineSwapMatchSchema,
  eligibleGroupsQuerySchema,
  myEntryQuerySchema,
  runSwapMatchingSchema,
  swapMarketTermQuerySchema,
  swapMatchIdParamsSchema,
  swapMatchesQuerySchema,
  updateSwapEntrySchema,
  withdrawSwapEntrySchema,
} from '../middleware/swapMarket.validation.js';
import * as adminController from '../controllers/swapMarketAdmin.controller.js';
import * as studentController from '../controllers/swapMarket.controller.js';

// Mounted automatically at /api/swap-market (Sprint 3, Smart Swap Marketplace). Owners: Khalid (coordinator routes
// below) and his feature partner (the student routes: entries and matches, SM-01, 02, 04, 07). Both add to this file.
const router = Router();
const NORMAL = authorize(ROLES.NORMAL_STUDENT);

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

// ---- Normal students: entries (SM-01, SM-02, SM-07) and their matches (SM-04) ----
router.get(
  '/eligible-groups',
  authenticate,
  NORMAL,
  validate(eligibleGroupsQuerySchema, 'query'),
  studentController.getEligibleGroups,
); // SM-01

router.post(
  '/entries',
  authenticate,
  NORMAL,
  validate(createSwapEntrySchema),
  studentController.createEntry,
); // SM-01

router.get(
  '/entries/me',
  authenticate,
  NORMAL,
  validate(myEntryQuerySchema, 'query'),
  studentController.getMyEntry,
); // SM-07

router.patch(
  '/entries/me',
  authenticate,
  NORMAL,
  validate(updateSwapEntrySchema),
  studentController.updateMyEntry,
); // SM-02

router.post(
  '/entries/me/withdraw',
  authenticate,
  NORMAL,
  validate(withdrawSwapEntrySchema),
  studentController.withdrawMyEntry,
); // SM-02

router.get(
  '/matches/:id',
  authenticate,
  NORMAL,
  validate(swapMatchIdParamsSchema, 'params'),
  studentController.getMyMatch,
); // SM-04

router.post(
  '/matches/:id/confirm',
  authenticate,
  NORMAL,
  validate(swapMatchIdParamsSchema, 'params'),
  studentController.confirmMatch,
); // SM-04, SM-05

router.post(
  '/matches/:id/decline',
  authenticate,
  NORMAL,
  validate(swapMatchIdParamsSchema, 'params'),
  validate(declineSwapMatchSchema),
  studentController.declineMatch,
); // SM-04, SM-06

export default router;
