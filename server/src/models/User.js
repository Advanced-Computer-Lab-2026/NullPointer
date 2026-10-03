import mongoose from 'mongoose';
import { ROLE_VALUES, STUDENT_ROLES, STAFF_EMAIL_DOMAIN, STUDENT_EMAIL_DOMAIN } from '../config/constants.js';
import { comparePassword } from '../utils/password.js';

<<<<<<< HEAD
const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    fullName: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLE_VALUES, required: true },
    isActive: { type: Boolean, default: true },
    resetToken: { type: String },
    resetTokenExpires: { type: Date },
=======
// Login identity for ALL five stakeholders. Student-only data lives in Student.js.
// There is no sign-up: accounts are created by seeds (or by an admin feature later).
const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false }, // never returned unless .select('+passwordHash')
    fullName: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLE_VALUES, required: true },
    isActive: { type: Boolean, default: true }, // REQ-010: deactivate instead of deleting
>>>>>>> origin/dev
  },
  { timestamps: true },
);

<<<<<<< HEAD
=======
// Students use @student.guc.edu.eg, staff use @guc.edu.eg.
>>>>>>> origin/dev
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

<<<<<<< HEAD
export default mongoose.model('User', userSchema);
=======
export default mongoose.model('User', userSchema);
>>>>>>> origin/dev
