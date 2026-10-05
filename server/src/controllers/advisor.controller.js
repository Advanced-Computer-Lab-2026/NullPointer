import Student from '../models/Student.js';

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