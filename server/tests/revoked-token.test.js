import { describe, it, expect } from 'vitest';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken, verifyToken } from '../src/utils/jwt.js';

describe('RevokedToken model', () => {
  it('requires jti, user and expiresAt', async () => {
    await expect(new RevokedToken({}).validate()).rejects.toThrow(/jti|user|expiresAt/);
  });

  it('expires rows automatically (TTL index on expiresAt) and keeps jti unique', () => {
    const indexes = RevokedToken.schema.indexes();
    expect(
      indexes.some(([keys, opts]) => keys.expiresAt === 1 && opts.expireAfterSeconds === 0),
    ).toBe(true);
    expect(indexes.some(([keys, opts]) => keys.jti === 1 && opts.unique === true)).toBe(true);
  });
});

describe('signToken', () => {
  it('gives every token its own id', () => {
    const user = { _id: '64b000000000000000000001', role: 'advisor' };
    const a = verifyToken(signToken(user));
    const b = verifyToken(signToken(user));
    expect(a.jti).toBeTruthy();
    expect(a.jti).not.toBe(b.jti);
  });
});
