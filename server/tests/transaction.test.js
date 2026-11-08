import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { runInTransaction } from '../src/utils/transaction.js';

const makeSession = () => ({
  withTransaction: vi.fn(async (fn) => fn()),
  endSession: vi.fn(async () => {}),
});

let session;
beforeEach(() => {
  session = makeSession();
  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
});

describe('runInTransaction', () => {
  it('passes the session, returns the result and ends the session', async () => {
    const result = await runInTransaction(async (received) => {
      expect(received).toBe(session);
      return 42;
    });
    expect(result).toBe(42);
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('ends the session and rethrows when the work fails', async () => {
    await expect(
      runInTransaction(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('explains the replica-set requirement', async () => {
    session.withTransaction.mockRejectedValue(
      new Error('Transaction numbers are only allowed on a replica set member or mongos'),
    );
    await expect(runInTransaction(async () => 1)).rejects.toThrow(/replica set/);
  });
});
