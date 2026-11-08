import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import {
  ROLE_VALUES,
  STUDENT_ROLES,
  STUDENT_EMAIL_DOMAIN,
  STAFF_EMAIL_DOMAIN,
} from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      select: false,
    },
    passwordHash: {
      type: String,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: ROLE_VALUES,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    statusChangedAt: {
      type: Date,
      default: null,
    },
    statusChangedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resetToken: {
      type: String,
      default: null,
    },
    resetTokenExpires: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

userSchema.pre('validate', function () {
  if (!this.password && !this.passwordHash) {
    this.invalidate('password', 'A password or password hash is required');
  }

  if (!this.email || !this.role) return;

  if (STUDENT_ROLES.includes(this.role)) {
    if (!this.email.endsWith(STUDENT_EMAIL_DOMAIN)) {
      this.invalidate('email', 'Student role requires a @student.guc.edu.eg email');
    }
  } else {
    if (!this.email.endsWith(STAFF_EMAIL_DOMAIN)) {
      this.invalidate('email', 'Staff role requires a @guc.edu.eg email');
    }
  }
});

userSchema.pre('save', async function () {
  if (this.isModified('password')) {
    this.passwordHash = await bcrypt.hash(this.password, 10);
    this.password = undefined;
    return;
  }

  // passwordHash is already expected to contain a bcrypt hash. Keep the
  // legacy password field only long enough to migrate documents on save.
  if (this.passwordHash && this.password !== undefined) {
    this.password = undefined;
  }
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  const pwd = this.passwordHash || this.password;
  if (!pwd) return false;
  try {
    return await bcrypt.compare(candidatePassword, pwd);
  } catch {
    return false;
  }
};

const User = mongoose.model('User', userSchema);

export default User;
