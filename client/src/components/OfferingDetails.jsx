import {
  Alert, Box, Chip, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';

// Show a term instant with its timezone, without treating it as a timetable time.
function formatDate(value) {
  return value ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' }) : 'Not available';
}

// Present a label and its persisted value consistently across offering metadata.
function Detail({ label, children }) {
  return <Box><Typography component="dt" fontWeight={600}>{label}</Typography>
    <Typography component="dd" sx={{ m: 0 }}>{children ?? 'Not available'}</Typography></Box>;
}

// Render the server's complete offering metadata and every teaching group's capacity.
export default function OfferingDetails({ offering }) {
  const { course, term, instructors = [], eligibleGroups = [], slots = [] } = offering;
  return (
    <Paper component="section" aria-labelledby="offering-details-heading" sx={{ p: { xs: 2, md: 3 } }}>
      <Stack spacing={3}>
        <Box>
          <Typography id="offering-details-heading" variant="h5" component="h2">
            Offering details: {course?.code} {course?.name}
          </Typography>
          <Chip label={offering.isPublished ? 'Published' : 'Unpublished'}
            color={offering.isPublished ? 'success' : 'default'} sx={{ mt: 1 }} />
        </Box>
        {!offering.isPublished && <Alert severity="info">
          This offering is unpublished and cannot be scheduled in this term.
        </Alert>}
        <Box component="dl" sx={{ m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <Detail label="Academic year and term">{term ? `${term.academicYear} — ${term.season}` : 'Not available'}</Detail>
          <Detail label="Assigned instructors">{instructors.join(', ') || 'None assigned'}</Detail>
          <Detail label="Eligible major / semester groups">{eligibleGroups.map(
            // Keep eligibility separate from catalogue recommendations.
            (group) => `${group.major} / semester ${group.semester}`,
          ).join(', ') || 'None'}</Detail>
          <Detail label="Course type">{course?.type}</Detail>
          <Detail label="Credit hours">{course?.creditHours}</Detail>
          <Detail label="Lecture / tutorial / lab hours">{course ? `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}` : 'Not available'}</Detail>
          <Detail label="Catalogue majors">{course?.majors?.join(', ')}</Detail>
          <Detail label="Recommended semesters">{course?.recommendedSemesters?.map(
            // Preserve the catalogue's own major and semester values.
            (group) => `${group.major} / semester ${group.semester}`,
          ).join(', ')}</Detail>
          <Detail label="Offering seasons">{course?.offeringSeasons?.join(', ')}</Detail>
          <Detail label="Prerequisites">{course?.prerequisites?.join(', ') || 'None'}</Detail>
          <Detail label="Term start">{formatDate(term?.termStart)}</Detail>
          <Detail label="Term end">{formatDate(term?.termEnd)}</Detail>
          <Detail label="Teaching start">{formatDate(term?.teachingStart)}</Detail>
          <Detail label="Teaching end">{formatDate(term?.teachingEnd)}</Detail>
          <Detail label="Advising deadline">{formatDate(term?.advisingDeadline)}</Detail>
          <Detail label="Swap deadline">{formatDate(term?.swapDeadline)}</Detail>
        </Box>
        <Box>
          <Typography variant="h6" component="h3">Lecture, tutorial and lab groups</Typography>
          <Typography color="text.secondary">Remaining capacity is calculated by the system.</Typography>
          {slots.length === 0 ? <Alert severity="info">No teaching groups recorded.</Alert> : (
            <TableContainer tabIndex={0} role="region" aria-label="Teaching groups and capacities">
              <Table size="small" aria-label="Offering teaching slots">
                <TableHead><TableRow>
                  {['Type', 'Group number', 'Day', 'Start', 'End', 'Room', 'Maximum capacity', 'Assigned students', 'Remaining capacity'].map(
                    // Label each slot field for table navigation.
                    (label) => <TableCell key={label}>{label}</TableCell>,
                  )}
                </TableRow></TableHead>
                <TableBody>{slots.map(
                  // Show server-supplied remaining capacity without a client-side replacement.
                  (slot) => <TableRow key={slot._id}>
                    <TableCell>{slot.type}</TableCell><TableCell>{slot.groupNumber}</TableCell>
                    <TableCell>{slot.day}</TableCell><TableCell>{slot.startTime}</TableCell>
                    <TableCell>{slot.endTime}</TableCell><TableCell>{slot.room}</TableCell>
                    <TableCell>{slot.maxCapacity}</TableCell><TableCell>{slot.assignedCount}</TableCell>
                    <TableCell>{slot.remainingCapacity ?? 'Not available'}</TableCell>
                  </TableRow>,
                )}</TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      </Stack>
    </Paper>
  );
}
