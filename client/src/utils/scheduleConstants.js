// Shared by the schedule pages and components (REQ-031, REQ-032, REQ-033).

// GUC teaching slots: the columns of the weekly calendar
export const TIME_SLOTS = [
  { label: '1st', start: '08:15', end: '09:45' },
  { label: '2nd', start: '10:00', end: '11:30' },
  { label: '3rd', start: '11:45', end: '13:15' },
  { label: '4th', start: '13:45', end: '15:15' },
  { label: '5th', start: '15:45', end: '17:15' },
];

// Colours of lectures, tutorials and labs (the same colours as the printed PDF)
export const SESSION_COLORS = {
  Lecture: { bg: '#DBEAFE', border: '#3B82F6' },
  Tutorial: { bg: '#DCFCE7', border: '#22C55E' },
  Lab: { bg: '#FEF3C7', border: '#F59E0B' },
};

// Chip colour of each schedule status
export const STATUS_COLORS = {
  Processed: 'success',
  'Ready for Student Review': 'info',
  Draft: 'default',
};