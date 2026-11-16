import User from '../models/User.js';
import Student from '../models/Student.js';
import Advisor from '../models/Advisor.js';
import AdvisorAssignment from '../models/AdvisorAssignment.js';
import { STAFF_EMAIL_DOMAIN, ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendEmail } from '../utils/sendEmail.js';
import { notifyEvent } from '../services/notification.service.js';

export const getAdvisorDropdownData = asyncHandler(async (req, res) => {
  const studentUsers = await User.find({
    role: ROLES.ADVISING_STUDENT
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

  const advisorRecords = await Advisor.find({ status: 'active' }).populate({
    path: 'user',
    select: 'fullName email role',
  });
  const advisors = advisorRecords
    .filter((record) => record.user)
    .map((record) => ({ ...record.user.toObject(), advisorId: record._id }));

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

export const lookupAdvisor = asyncHandler(async (req, res) => {
  const advisorEmail = String(req.query.email || '').trim().toLowerCase();
  if (!advisorEmail) throw ApiError.badRequest('Advisor GUC email is required');
  if (!advisorEmail.endsWith(STAFF_EMAIL_DOMAIN)) {
    throw ApiError.badRequest(`Advisor email must end with ${STAFF_EMAIL_DOMAIN}`);
  }

  const advisorUser = await User.findOne({
    email: advisorEmail,
    role: ROLES.ADVISOR,
  }).select('fullName email');
  if (!advisorUser) throw ApiError.notFound('No advisor found with this GUC email');

  const advisor = await Advisor.findOne({ user: advisorUser._id, status: 'active' });
  if (advisor) throw ApiError.badRequest(`Advisor ${advisorUser.email} is already active.`);

  res.json({
    success: true,
    advisor: { _id: advisorUser._id, fullName: advisorUser.fullName, email: advisorUser.email },
  });
});

// REQ-011: Add/Activate advisor using GUC email
export const addAdvisorSystem = asyncHandler(async (req, res) => {
  const advisorEmail = String(req.body.advisorEmail || '').trim().toLowerCase();

  if (!advisorEmail) throw ApiError.badRequest('Advisor GUC email is required');
  if (!advisorEmail.endsWith(STAFF_EMAIL_DOMAIN)) {
    throw ApiError.badRequest(`Advisor email must end with ${STAFF_EMAIL_DOMAIN}`);
  }

  const advisor = await User.findOne({
    email: advisorEmail,
    role: ROLES.ADVISOR
  });

  if (!advisor) {
    throw ApiError.notFound('No advisor found with this GUC email');
  }

  let advisorRecord = await Advisor.findOne({ user: advisor._id });
  if (advisorRecord?.status === 'active') {
    throw ApiError.badRequest(`Advisor ${advisor.email} is already active.`);
  }
  if (!advisorRecord) {
    advisorRecord = new Advisor({ user: advisor._id, addedBy: req.user._id });
  } else {
    advisorRecord.status = 'active';
    advisorRecord.addedBy = req.user._id;
    advisorRecord.addedAt = new Date();
    advisorRecord.removedAt = null;
  }
  await advisorRecord.save();

  const email = await sendLifecycleEmail({
    to: advisor.email,
    subject: 'Added to Advising System',
    text: `Hello ${advisor.fullName},\n\nYou have been added to the advising system.`,
  });

  res.json({
    success: true,
    message: email.sent
      ? `Advisor ${advisor.fullName} added to the advising system.`
      : `Advisor ${advisor.fullName} was added, but the email could not be sent.`,
    emailSent: email.sent,
    advisor: { _id: advisor._id, fullName: advisor.fullName, email: advisor.email },
  });
});

export const assignAdvisor = asyncHandler(async (req, res) => {
  const { studentEmail, advisorEmail } = req.body;

  if (!studentEmail || !advisorEmail) {
    throw ApiError.badRequest('Student email and advisor GUC email are required');
  }

  const studentUser = await User.findOne({ email: studentEmail.toLowerCase().trim() });
  if (!studentUser) throw ApiError.notFound('Student user not found');

  if (studentUser.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.badRequest('Only advising students can be assigned an advisor');
  }

  const student = await Student.findOne({ user: studentUser._id });
  if (!student) throw ApiError.notFound('Student record not found');

  const advisorUser = await User.findOne({ email: advisorEmail.toLowerCase().trim(), role: ROLES.ADVISOR });
  if (!advisorUser) throw ApiError.notFound('Advisor not found with this GUC email');
  const advisorRecord = await Advisor.findOne({ user: advisorUser._id, status: 'active' });
  if (!advisorRecord) throw ApiError.notFound('Active advisor not found with this GUC email');

  if (String(student.advisor) === String(advisorUser._id) ||
      await AdvisorAssignment.exists({ student: student._id, advisor: advisorRecord._id, unassignedAt: null })) {
    throw ApiError.conflict('This student is already assigned to that advisor');
  }

  await AdvisorAssignment.updateMany(
    { student: student._id, unassignedAt: null },
    { $set: { unassignedAt: new Date() } },
  );

  await AdvisorAssignment.create({
    student: student._id,
    advisor: advisorRecord._id,
    assignedBy: req.user._id,
  });
  student.advisor = advisorUser._id;
  await student.save();

  // REQ-119: the advisor the student is assigned to now is told, after the assignment is saved.
  await notifyEvent('advisor.studentAssigned', {
    users: [advisorUser._id],
    actor: req.user._id,
    studentName: studentUser.fullName,
  });

  res.json({ success: true, message: `Advisor ${advisorUser.fullName} assigned successfully`, student });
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
    const previousRecord = await Advisor.findOne({ user: previousAdvisor._id });
    if (previousRecord) {
      await AdvisorAssignment.updateOne(
        { student: student._id, advisor: previousRecord._id, unassignedAt: null },
        { $set: { unassignedAt: new Date() } },
      );
    }
  }

  res.json({ success: true, message: 'Advisor removed successfully. History preserved.', student });
});

// REQ-012: Remove advisor from advising system using GUC email
export const removeAdvisorSystem = asyncHandler(async (req, res) => {
  const advisorEmail = String(req.body.advisorEmail || '').trim().toLowerCase();

  if (!advisorEmail) throw ApiError.badRequest('Advisor GUC email is required');
  if (!advisorEmail.endsWith(STAFF_EMAIL_DOMAIN)) {
    throw ApiError.badRequest(`Advisor email must end with ${STAFF_EMAIL_DOMAIN}`);
  }

  const advisor = await User.findOne({ email: advisorEmail, role: ROLES.ADVISOR });
  if (!advisor) throw ApiError.notFound('No advisor found with this GUC email');
  const advisorRecord = await Advisor.findOne({ user: advisor._id, status: 'active' });
  if (!advisorRecord) throw ApiError.badRequest(`Advisor ${advisor.email} is already removed.`);

  const affectedStudents = await Student.find({ advisor: advisor._id });
  const now = new Date();
  for (const student of affectedStudents) {
    await AdvisorAssignment.updateMany(
      { student: student._id, advisor: advisorRecord._id, unassignedAt: null },
      { $set: { unassignedAt: now } },
    );
    student.advisor = null;
    await student.save();
  }
  advisorRecord.status = 'removed';
  advisorRecord.removedAt = now;
  await advisorRecord.save();

  const email = await sendLifecycleEmail({
    to: advisor.email,
    subject: 'Removed from Advising System',
    text: `Hello ${advisor.fullName},\n\nYou have been removed from the advising system. Your previous assignment history is preserved.`,
  });

  res.json({
    success: true,
    message: email.sent
      ? `Advisor ${advisor.fullName} removed from the advising system.`
      : `Advisor ${advisor.fullName} was removed, but the email could not be sent.`,
    emailSent: email.sent,
    affectedStudents: affectedStudents.length,
  });
});

const sendLifecycleEmail = async (options) => {
  try {
    await sendEmail(options);
    return { sent: true };
  } catch (error) {
    console.error('Advisor lifecycle email failed:', error.message);
  }
  return { sent: false };
};