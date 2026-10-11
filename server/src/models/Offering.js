import mongoose from 'mongoose';
import {
  MAJORS,
  SLOT_DAYS,
  SLOT_TIME_REGEX,
  SLOT_TYPE_VALUES,
} from '../config/constants.js';

// Requires at least one value for offering metadata arrays.
function hasValues(values) {
  return Array.isArray(values) && values.length > 0;
}

// Confirms that each eligible major and semester combination appears once.
function hasDistinctEligibleGroups(groups) {
  const keys = new Set(groups.map(({ major, semester }) => `${major}:${semester}`));
  return keys.size === groups.length;
}

// Confirms that no two slots share the same type, group, time and room.
function hasDistinctSlots(slots) {
  const keys = new Set(
    slots.map(({ type, groupNumber, day, startTime, endTime, room }) =>
      [type, groupNumber, day, startTime, endTime, room].join('\u0000'),
    ),
  );
  return keys.size === slots.length;
}

// Compares zero-padded HH:mm values within the same timetable day.
function endsAfterStart(endTime) {
  return endTime > this.startTime;
}

// Keeps stored assignments within the capacity of this embedded slot.
function fitsCapacity(assignedCount) {
  return Number.isInteger(assignedCount) && assignedCount <= this.maxCapacity;
}

const eligibleGroupSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORS, required: true },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
      validate: Number.isInteger,
    },
  },
  { _id: false, timestamps: true },
);

const slotSchema = new mongoose.Schema(
  {
    type: { type: String, enum: SLOT_TYPE_VALUES, required: true },
    groupNumber: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    day: { type: String, enum: SLOT_DAYS, required: true },
    startTime: { type: String, match: SLOT_TIME_REGEX, required: true },
    endTime: {
      type: String,
      match: SLOT_TIME_REGEX,
      required: true,
      validate: { validator: endsAfterStart, message: 'endTime must be after startTime' },
    },
    room: { type: String, trim: true, required: true },
    maxCapacity: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    assignedCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: { validator: fitsCapacity, message: 'assignedCount must fit maxCapacity' },
    },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

// Derives remaining seats from persisted capacity and assignments without storing a second count.
slotSchema.virtual('remainingCapacity').get(function remainingCapacity() {
  return this.maxCapacity - this.assignedCount;
});

const offeringSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    // #TODO: instructors are names because no instructor model/reference contract exists.
    // Replace with agreed instructor references and existence checks when that dependency is ready.
    instructors: {
      type: [{ type: String, trim: true, required: true }],
      required: true,
      validate: { validator: hasValues, message: 'At least one instructor is required' },
    },
    eligibleGroups: {
      type: [eligibleGroupSchema],
      required: true,
      validate: [
        { validator: hasValues, message: 'At least one eligible group is required' },
        { validator: hasDistinctEligibleGroups, message: 'Eligible groups must be distinct' },
      ],
    },
    isPublished: { type: Boolean, required: true },
    slots: {
      type: [slotSchema],
      required: true,
      validate: [
        { validator: hasValues, message: 'At least one slot is required' },
        { validator: hasDistinctSlots, message: 'Slots must be distinct' },
      ],
    },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

offeringSchema.index({ course: 1, term: 1 }, { unique: true });

export default mongoose.model('Offering', offeringSchema);
