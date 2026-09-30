import { Router } from 'express';
import mongoose from 'mongoose';

const router = Router();

// GET /api/health -> proves the API is up and shows whether the database is connected.
router.get('/', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      uptime: process.uptime(),
    },
  });
});

export default router;
