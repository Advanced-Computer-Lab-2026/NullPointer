import mongoose from 'mongoose';
import { ROLE_VALUES, STUDENT_ROLES, STAFF_EMAIL_DOMAIN, STUDENT_EMAIL_DOMAIN } from '../config/constants.js';
import { comparePassword } from '../utils/password.js';

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    fullName: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLE_VALUES, required: true },
    isActive: { type: Boolean, default: true },
    // REQ-010: who last activated or deactivated the account, and when. Accounts are never deleted.
    statusChangedAt: { type: Date },
    statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resetToken: { type: String },
    resetTokenExpires: { type: Date },
  },
  { timestamps: true },
);

// Students use @student.guc.edu.eg, staff use @guc.edu.eg.
userSchema.path('email').validate(function (email) {
  const isStudent = STUDENT_ROLES.includes(this.role);
  return isStudent ? email.endsWith(STUDENT_EMAIL_DOMAIN) : email.endsWith(STAFF_EMAIL_DOMAIN);
}, 'Students need a @student.guc.edu.eg email; staff need a @guc.edu.eg email');

userSchema.methods.comparePassword = function (plain) {
  return comparePassword(plain, this.passwordHash);
};

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    return ret;
  },
});

export default mongoose.model('User', userSchema);
