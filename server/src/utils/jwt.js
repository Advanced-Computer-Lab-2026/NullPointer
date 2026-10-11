import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';

// Every token gets a unique id (the "jti" claim) so one single token can be revoked on logout (REQ-003).
export const signToken = (user) =>
  jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    jwtid: randomUUID(),
  });

export const verifyToken = (token) => jwt.verify(token, env.jwtSecret);
