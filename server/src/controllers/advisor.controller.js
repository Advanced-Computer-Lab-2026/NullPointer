import User from '../models/User.js';
import Student from '../models/Student.js';
import Notification from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendEmail } from '../utils/sendEmail.js';

export const getAdvisorDropdownData = asyncHandler(async (req, res) => {
  const studentUsers = await User.find({ 
    role: { $in: ['advising_student', 'advising-student'] } 
  }).select('_id fullName email role');

  const userIds = studentUsers.map(u => u._id);

  const students = await Student.find({ user: { $in: userIds } })
    .populate({
      path: 'user',
      select: 'fullName email role'
    })
    .populate('advisor', 'fullName email role');

  const formattedStudents = students.map(s => ({
    _id: s.user?._id || s._id,
    studentDocId: s._id,
    fullName: s.user?.fullName || 'Unknown',
    email: s.user?.email || '',
    advisor: s.advisor ? s.advisor._id : null,
    advisorObj: s.advisor || null
  }));

  const advisors = await User.find({ 
    role: { $in: ['advisor', 'faculty'] },$or: [{ status: 'active' }, { isActive: true }] 
  }).select('fullName email role status isActive');
  
  res.json({ success: true, data: { students: formattedStudents, advisors } });
});

export const getMyAdvisor = asyncHandler(async (req, res) => {
  let studentDoc = await Student.findOne({ user: req.user._id }).populate('advisor', 'fullName email role');
  if (!studentDoc) {
    studentDoc = await User.findById(req.user._id).populate('advisor', 'fullName email role');
  }
  
  if (!studentDoc) throw ApiError.notFound('Student record not found');

  res.json({ success: true, advisor: studentDoc.advisor || null });
});

// REQ-011: Add/Activate advisor using GUC email
export const addAdvisorSystem = asyncHandler(async (req, res) => {
  const { advisorEmail } = req.body;

  if (!advisorEmail) {
    throw ApiError.badRequest('Advisor GUC email is required');
  }

  const advisor = await User.findOne({ 
    email: advisorEmail.toLowerCase().trim(), 
    role: { $in: ['advisor', 'faculty'] } 
  });
  
  if (!advisor) {
    throw ApiError.notFound('No valid advisor or faculty member found with this GUC email');
  }

  if (advisor.status === 'active' || advisor.isActive === true) {
    throw ApiError.badRequest(`Advisor ${advisor.email} is already active.`);
  }

  advisor.status = 'active';
  advisor.isActive = true;
  await advisor.save();

  try {
    await sendEmail({
      to: advisor.email,
      subject: 'Added to Advising System',
      text: `Hello ${advisor.fullName},\n\nYou have been added and activated in the advising system.`,
    });
  } catch (emailErr) {
    console.error('Email sending failed:', emailErr.message);
  }

  res.json({ success: true, message: `Advisor ${advisor.email} added/activated in the system successfully.` });
});

export const assignAdvisor = asyncHandler(async (req, res) => {
  const { studentEmail, advisorEmail } = req.body;

  if (!studentEmail || !advisorEmail) {
    throw ApiError.badRequest('Student email and advisor GUC email are required');
  }

  const studentUser = await User.findOne({ email: studentEmail.toLowerCase().trim() });
  if (!studentUser) throw ApiError.notFound('Student user not found');

  const student = await Student.findOne({ user: studentUser._id });
  if (!student) throw ApiError.notFound('Student record not found');

  const advisor = await User.findOne({ 
    email: advisorEmail.toLowerCase().trim(), 
    role: { $in: ['advisor', 'faculty'] },$or: [{ status: 'active' }, { isActive: true }] 
  });
  if (!advisor) throw ApiError.notFound('Active advisor not found with this GUC email');

  student.advisor = advisor._id;
  await student.save();

  await Notification.create({
    user: advisor._id,
    title: 'New Student Assigned',
    message: `You have been assigned as an advisor to student ${studentUser.fullName} (${studentUser.email}).`,
  });

  try {
    await sendEmail({
      to: advisor.email,
      subject: 'Added to Advising System - New Student Assignment',
      text: `Hello ${advisor.fullName},\n\nYou have been added as an advisor for student ${studentUser.fullName} (${studentUser.email}).`,
    });
  } catch (emailErr) {
    console.error('Email sending failed:', emailErr.message);
  }

  res.json({ success: true, message: `Advisor ${advisor.fullName} assigned successfully`, student });
});

export const removeAdvisor = asyncHandler(async (req, res) => {
  const { studentEmail } = req.body;

  if (!studentEmail) {
    throw ApiError.badRequest('Student email is required');
  }

  const studentUser = await User.findOne({ email: studentEmail.toLowerCase().trim() });
  if (!studentUser) throw ApiError.notFound('Student user not found');

  const student = await Student.findOne({ user: studentUser._id }).populate('advisor');
  if (!student) throw ApiError.notFound('Student record not found');

  const previousAdvisor = student.advisor;

  student.advisor = null;
  await student.save();

  if (previousAdvisor) {
    await Notification.create({
      user: previousAdvisor._id,
      title: 'Advisor Unassigned',
      message: `You have been removed as an advisor for student ${studentUser.fullName}.`,
    });
  }

  res.json({ success: true, message: 'Advisor removed successfully. History preserved.', student });
});

// REQ-012: Remove advisor from advising system using GUC email
export const removeAdvisorSystem = asyncHandler(async (req, res) => {
  const { advisorEmail } = req.body;

  if (!advisorEmail) {
    throw ApiError.badRequest('Advisor GUC email is required');
  }

  const advisor = await User.findOne({ 
    email: advisorEmail.toLowerCase().trim(), 
    role: { $in: ['advisor', 'faculty'] } 
  });
  
  if (!advisor) {
    throw ApiError.notFound('No advisor or faculty member found with this GUC email');
  }

  if (advisor.status === 'inactive' || advisor.isActive === false) {
    throw ApiError.badRequest(`Advisor ${advisor.email} is already removed/inactive.`);
  }

  await Student.updateMany({ advisor: advisor._id }, { $set: { advisor: null } });
  
  advisor.status = 'inactive';
  advisor.isActive = false;
  await advisor.save();

  try {
    await sendEmail({
      to: advisor.email,
      subject: 'Removed from Advising System',
      text: `Hello ${advisor.fullName},\n\nYou have been removed from the advising system. Your previous history and actions are preserved.`,
    });
  } catch (emailErr) {
    console.error('Email sending failed:', emailErr.message);
  }

  res.json({ success: true, message: `Advisor ${advisor.email} removed from advising system. History preserved.` });
});