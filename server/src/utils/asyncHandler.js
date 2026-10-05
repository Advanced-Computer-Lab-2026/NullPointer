// Wrap async route handlers so a thrown error reaches the error handler:
// router.get('/', asyncHandler(async (req, res) => { ... }));
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
