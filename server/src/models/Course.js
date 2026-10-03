import mongoose from 'mongoose';

// #TODO REQ-018: replace this dependency stub with the complete catalogue schema.
// Add creditHours, type, majors, recommendedSemester, offeringSeasons, prerequisites
// and lecture/tutorial/lab hours from the verified MET/DMET curriculum sheet.
// Preserve exact code spelling/spacing and the Course identity used by Offering.
const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export default mongoose.model('Course', courseSchema);
