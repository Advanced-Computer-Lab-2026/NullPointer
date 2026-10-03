import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const signToken = (user) =>
<<<<<<< HEAD
  jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
=======
  jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
>>>>>>> origin/dev

export const verifyToken = (token) => jwt.verify(token, env.jwtSecret);
