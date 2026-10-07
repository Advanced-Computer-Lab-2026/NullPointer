import mongoose from 'mongoose';

// REQ-003: a login token that was logged out. authenticate rejects any token whose id (jti) is stored here.
// Mongo deletes each row automatically when the token would have expired anyway, so the collection stays small.
const revokedTokenSchema = new mongoose.Schema(
  {
    jti: { type: String, required: true, unique: true }, // the token's unique id
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true }, // when the token itself expires
  },
  { timestamps: true },
);

revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // TTL index: remove the row at expiresAt

export default mongoose.model('RevokedToken', revokedTokenSchema);
