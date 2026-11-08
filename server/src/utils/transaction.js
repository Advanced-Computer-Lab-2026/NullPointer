import mongoose from 'mongoose';

// Several documents, one transaction: either every change is saved or none is (swap, slot change, payment, refund).
//   const result = await runInTransaction(async (session) => {
//     await Offering.updateOne(filter, update, { session });
//     await Schedule.updateOne(filter2, update2, { session });
//     return somethingToReturn;
//   });
// Pass `session` to EVERY database call inside. MongoDB may run the function again after a temporary error, so keep it
// free of side effects that cannot be repeated (do not send emails or notifications inside it: do that after it returns).
// Needs a replica set (every Atlas cluster is one). In tests, mock this file so that it only calls the function:
//   vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
export async function runInTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    if (/replica set|Transaction numbers/i.test(err?.message ?? '')) {
      throw new Error(
        'Transactions need a MongoDB replica set (an Atlas cluster). See docs/ATLAS_SETUP.md.',
      );
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
