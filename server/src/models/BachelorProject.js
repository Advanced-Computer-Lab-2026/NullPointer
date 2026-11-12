import mongoose from 'mongoose';
import { TERM_SEASONS } from '../config/constants.js';
const { ObjectId } = mongoose.Schema.Types;

export const PROJECT_SEASONS = ['Winter', 'Spring'];

const courseSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true, trim: true },
    group: { type: String, enum: ['core', 'humanities'], required: true },
  },
  { _id: false },

);

// REQ-060: a bachelor project added to an eligible advising student, taken in Winter or Spring.
const bachelorProjectSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true, unique: true },
    term: { type: ObjectId, ref: 'Term' }, // empty when that season has no term yet (extra courses then cannot be requested)
    season: { type: String, enum: TERM_SEASONS, required: true },
    courses: { type: [courseSchema], default: [] },
    extraHoursRequest: { type: ObjectId, ref: 'ExtraHoursRequest' },
    createdBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);


export default mongoose.model('BachelorProject', bachelorProjectSchema);

