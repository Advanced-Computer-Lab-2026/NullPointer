import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Notification from '../src/models/Notification.js';
import { ROLE_VALUES } from '../src/config/constants.js';
import { notificationsForRole } from '../seeds/02-notifications.seed.js';

// Checks the notification seed data against the real schema (no database needed).
describe('notification seed data (REQ-005)', () => {
  it('gives every role valid notifications with some unread and some read', async () => {
    for (const role of ROLE_VALUES) {
      const items = notificationsForRole(role);
      expect(items.length).toBeGreaterThanOrEqual(3);
      expect(items.some((n) => !n.isRead)).toBe(true);
      expect(items.some((n) => n.isRead)).toBe(true);
      for (const n of items) {
        await new Notification({ ...n, user: new mongoose.Types.ObjectId() }).validate();
      }
    }
  });
});
