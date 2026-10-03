import { ApiError } from '../utils/ApiError.js';

// Validates req.body (or req.query / req.params) against a Joi schema. Unknown fields are removed.
// Usage: router.post('/', validate(mySchema), controller.create)
export const validate =
  (schema, source = 'body') =>
  (req, _res, next) => {
<<<<<<< HEAD
    const { error, value } = schema.validate(req[source], {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) {
      const details = error.details.map((d) => ({
        path: d.path.join('.'),
        message: d.message.replace(/"/g, ''),
      }));
=======
    const { error, value } = schema.validate(req[source], { abortEarly: false, stripUnknown: true });
    if (error) {
      const details = error.details.map((d) => ({ path: d.path.join('.'), message: d.message.replace(/"/g, '') }));
>>>>>>> origin/dev
      return next(ApiError.badRequest('Validation failed', details));
    }
    req[source] = value;
    next();
  };
