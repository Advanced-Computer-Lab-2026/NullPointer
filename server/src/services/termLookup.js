import mongoose from 'mongoose';

// Read-only access to the `terms` collection for features that only need a term's dates.
// The Term model is owned by REQ-016/017; reading the collection directly avoids defining a second Term model.
// Once Term.js is on dev this can switch to: import Term from '../models/Term.js'.
const terms = () => mongoose.connection.collection('terms');

export const findTermById = (id) =>
  terms().findOne({ _id: new mongoose.Types.ObjectId(String(id)) });

// The term currently being advised: the one whose advising deadline is the nearest still ahead.
export const findOpenAdvisingTerm = (now = new Date()) =>
  terms()
    .find({ advisingDeadline: { $gt: now } })
    .sort({ advisingDeadline: 1 })
    .limit(1)
    .next();

export const findLatestTerm = () => terms().find().sort({ termStart: -1 }).limit(1).next();