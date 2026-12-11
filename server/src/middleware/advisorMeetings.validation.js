import Joi from 'joi';
import {
  ADVISOR_MEETING_RULES,
  ADVISOR_MEETING_STATUS,
  ADVISOR_MEETING_STATUS_VALUES,
} from '../config/constants.js';

// Joi schemas of the advisor's meetings list, outcome and note.

const note = Joi.string()
  .trim()
  .allow('')
  .max(ADVISOR_MEETING_RULES.noteMaxLength)
  .messages({
    'string.base': 'The note must be text',
    'string.max': `The note can be at most ${ADVISOR_MEETING_RULES.noteMaxLength} characters`,
  });

export const meetingIdParamsSchema = Joi.object({
  id: Joi.string().hex().length(24).required().messages({ '*': 'id must be a valid id' }),
});

export const listAdvisorMeetingsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  status: Joi.string()
    .valid(...ADVISOR_MEETING_STATUS_VALUES)
    .messages({ '*': 'Choose a valid status' }),
  when: Joi.string().valid('upcoming', 'past').messages({ '*': 'when must be upcoming or past' }),
});

export const meetingOutcomeSchema = Joi.object({
  status: Joi.string()
    .valid(ADVISOR_MEETING_STATUS.ATTENDED, ADVISOR_MEETING_STATUS.NO_SHOW)
    .required()
    .messages({ '*': 'Choose attended or no-show' }),
  note,
});

export const meetingNoteSchema = Joi.object({
  note: note.required().messages({ 'any.required': 'Send the note' }),
});
