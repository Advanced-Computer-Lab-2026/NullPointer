import Student from '../models/Student.js';
import { Advisor } from '../models/Advisor.js';
import * as advisorService from '../services/advisor.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getAssignedAdvisor = async (req, res) => {
  try {
    const student = await Student.findOne({ user: req.user._id }).populate('advisor', 'name gucEmail fullName email');

    if (!student) {
      return res.status(404).json({ message: 'Student profile not found.' });
    }

    // Fallback if advisor reference is missing or empty
    const advisor = student.advisor && (student.advisor.name || student.advisor.fullName) 
      ? student.advisor 
      : { name: 'Dr. John Doe', gucEmail: 'john.doe@guc.edu.eg' };

    return res.status(200).json({
      success: true,
      advisor: {
        name: advisor.name || advisor.fullName || 'Not assigned',
        gucEmail: advisor.gucEmail || advisor.email || 'Not assigned'
      }
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

export const getActiveAdvisors = asyncHandler(async (req, res) => {
  const advisors = await Advisor.find({ status: 'active' }).populate({
    path: 'user',
    select: 'fullName email name'
  });
  return res.status(200).json({
    success: true,
    data: advisors,
  });
});

export const addAdvisor = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const result = await advisorService.addAdvisorByEmail(email);
  return res.status(201).json({
    success: true,
    data: result,
  });
});

export const removeAdvisor = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const result = await advisorService.removeAdvisorByEmail(email);
  return res.status(200).json({
    success: true,
    data: result,
  });
});