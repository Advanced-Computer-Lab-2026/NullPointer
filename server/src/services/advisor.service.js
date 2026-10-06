import { Advisor } from '../models/Advisor.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import nodemailer from 'nodemailer';

const sendEmail = async ({ to, subject, text }) => {
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.ethereal.email',
    port: process.env.EMAIL_PORT || 587,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    }
  });

  await transporter.sendMail({
    from: `"University Scheduling System" <${process.env.EMAIL_FROM || 'no-reply@guc.edu.eg'}>`,
    to,
    subject,
    text
  });
};

export const addAdvisorByEmail = async (email) => {
  const user = await User.findOne({ email });
  if (!user || user.role !== 'advisor') {
    throw new ApiError(404, 'Advisor user account not found with this email');
  }

  let advisor = await Advisor.findOne({ user: user._id });
  if (!advisor) {
    advisor = new Advisor({
      user: user._id,
      status: 'active'
    });
  } else {
    if (advisor.status === 'active') {
      throw new ApiError(400, 'Advisor is already active');
    }
    advisor.status = 'active';
    advisor.removedAt = undefined;
  }

  await advisor.save();

  try {
    await sendEmail({
      to: user.email,
      subject: 'Added to Advising System',
      text: `Hello ${user.fullName || user.name},\n\nYou have been added as an advisor in the University Scheduling System.`
    });
  } catch (error) {
    console.error('Failed to send addition email:', error.message);
  }

  return {
    fullName: user.fullName || user.name,
    email: user.email,
    status: advisor.status
  };
};

export const removeAdvisorByEmail = async (email) => {
  const user = await User.findOne({ email });
  if (!user || user.role !== 'advisor') {
    throw new ApiError(404, 'Advisor not found with this email');
  }

  const advisor = await Advisor.findOne({ user: user._id });
  if (!advisor) {
    throw new ApiError(404, 'Advisor profile not found');
  }

  if (advisor.status === 'removed') {
    throw new ApiError(400, 'Advisor is already removed');
  }

  // Deactivate, never delete (preserves schedule/activity history)
  advisor.status = 'removed';
  advisor.removedAt = new Date();
  await advisor.save();

  try {
    await sendEmail({
      to: user.email,
      subject: 'Removed from Advising System',
      text: `Hello ${user.fullName || user.name},\n\nYou have been removed from the advising system.`
    });
  } catch (error) {
    console.error('Failed to send removal email:', error.message);
  }

  return { email: user.email, status: advisor.status, removedAt: advisor.removedAt };
};