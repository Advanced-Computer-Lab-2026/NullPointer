import { describe, it, expect } from 'vitest';
import Joi from 'joi';
import { validate } from '../src/middleware/validate.js';

<<<<<<< HEAD
const schema = Joi.object({
  name: Joi.string().trim().required(),
  age: Joi.number().integer().min(18),
});
const run = (req, source) => {
  let error;
  validate(schema, source)(req, {}, (e) => {
    error = e;
  });
=======
const schema = Joi.object({ name: Joi.string().trim().required(), age: Joi.number().integer().min(18) });
const run = (req, source) => {
  let error;
  validate(schema, source)(req, {}, (e) => { error = e; });
>>>>>>> origin/dev
  return error;
};

describe('validate middleware (Joi)', () => {
  it('passes valid input, trims strings and removes unknown fields', () => {
    const req = { body: { name: '  Hana ', age: 20, admin: true } };
    expect(run(req)).toBeUndefined();
    expect(req.body).toEqual({ name: 'Hana', age: 20 });
  });

  it('answers 400 with one detail per problem and no quotes in the messages', () => {
    const error = run({ body: { age: 10 } });
    expect(error.statusCode).toBe(400);
    expect(error.details.map((d) => d.path).sort()).toEqual(['age', 'name']);
    expect(error.details.every((d) => !d.message.includes('"'))).toBe(true);
  });

  it('can validate the query string instead of the body', () => {
    const req = { query: { name: 'Omar', age: '21' } };
    expect(run(req, 'query')).toBeUndefined();
    expect(req.query.age).toBe(21);
  });
});
