import Advisor from '../models/Advisor.js';
import Student from '../models/Student.js';
import User from '../models/User.js';

export const getAssignedAdvisor = async (req, res) => {
  try {
    const student = await Student.findOne({ user: req.user._id }).populate('advisor', 'name gucEmail fullName email');

    if (!student) {
      return res.status(404).json({ message: 'Student profile not found.' });
    }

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

export const addAdvisor = async (req, res) => {
  try {
    const { gucEmail } = req.body;

    if (!gucEmail) {
      return res.status(400).json({ success: false, message: 'GUC email is required.' });
    }

    const advisorUser = await User.findOne({
      $or: [{ gucEmail }, { email: gucEmail }],
      role: { $regex: /^advisor$/i }
    });

    if (!advisorUser) {
      return res.status(404).json({ success: false, message: 'Advisor not found or invalid role with this GUC email.' });
    }

    await Advisor.findOneAndUpdate(
      { user: advisorUser._id },
      {
        status: 'active',
        addedBy: req.user._id,
        addedAt: new Date()
      },
      { upsert: true, new: true }
    );

    return res.status(200).json({
      success: true,
      message: 'Advisor added successfully.',
      advisor: {
        fullName: advisorUser.fullName || advisorUser.name,
        gucEmail: advisorUser.gucEmail || advisorUser.email
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};