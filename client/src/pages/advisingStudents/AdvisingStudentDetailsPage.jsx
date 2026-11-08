import { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import dayjs from 'dayjs';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
} from '../../api/advisingStudents';
import { requestExtraCredit } from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { AuthContext } from '../../context/AuthContext';
import { PageContainer, PageHeader, SectionCard, InlineAlert } from '../../ui';

function Field({ label, value }) {
  return (
    <Stack direction="row" spacing={2} sx={{ py: 0.75 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 180, flexShrink: 0, fontWeight: 500 }}>
        {label}
      </Typography>
      <Typography variant="body2">{value ?? '—'}</Typography>
    </Stack>
  );
}

const TYPE_LABELS = {
  preferredDay: 'Preferred day',
  avoidedDay: 'Avoided day',
  desiredDayOff: 'Desired day off',
  preferredTimeRange: 'Preferred time range',
  avoidedTimeRange: 'Avoided time range',
  preferredGroup: 'Preferred group',
};

function describeItem(item) {
  const label = TYPE_LABELS[item.type] ?? item.type;
  if (item.startTime && item.endTime) {
    return `${label}: ${item.startTime}–${item.endTime}${item.day ? ` on ${item.day}` : ''}`;
  }
  if (item.groupNumber) {
    const target = [item.courseCode, item.slotType].filter(Boolean).join(' ');
    return `${label}: group ${item.groupNumber}${target ? ` (${target})` : ''}`;
  }
  return `${label}: ${item.day ?? '—'}`;
}

const emptyCourse = () => ({ courseId: '', hours: 3, isRepeated: false });

export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useContext(AuthContext);

  const [result, setResult] = useState({ id: null, student: null, error: '' });
  const [prefsResult, setPrefsResult] = useState({ id: null, data: null, error: '' });

  const [extraCreditOpen, setExtraCreditOpen] = useState(false);
  const [ecRequestedHours, setEcRequestedHours] = useState(3);
  const [ecCourses, setEcCourses] = useState([emptyCourse()]);
  const [ecLoading, setEcLoading] = useState(false);
  const [ecError, setEcError] = useState('');
  const [toast, setToast] = useState(null);
  const [termId, setTermId] = useState('');

  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams(location.search);
    const qTerm = params.get('termId');
    if (qTerm) setTermId(qTerm);

    getAdvisingStudentDetails(id)
      .then((student) => {
        if (!ignore) {
          setResult({ id, student, error: '' });
          if (student?.termId) setTermId(student.termId);
          if (student?.term?._id) setTermId(student.term._id);
        }
      })
      .catch((e) => {
        if (!ignore) setResult({ id, student: null, error: getErrorMessage(e) });
      });
    return () => {
      ignore = true;
    };
  }, [id, location.search]);

  useEffect(() => {
    let ignore = false;
    getAdvisingStudentPreferences(id)
      .then((data) => {
        if (!ignore) {
          setPrefsResult({ id, data, error: '' });
          if (data?.term?._id) setTermId(data.term._id);
        }
      })
      .catch((e) => {
        if (!ignore) setPrefsResult({ id, data: null, error: getErrorMessage(e) });
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  const loading = result.id !== id;
  const student = loading ? null : result.student;
  const error = loading ? '' : result.error;

  const prefsLoading = prefsResult.id !== id;
  const prefs = prefsLoading ? null : prefsResult.data;
  const prefsError = prefsLoading ? '' : prefsResult.error;

  const isAssignedAdvisor =
    student?.advisor?.email && user?.email && student.advisor.email === user.email;

  const showToast = (severity, text) => setToast({ severity, text });

  const handleOpenExtraCredit = () => {
    if (student?.academicStanding?.toLowerCase().includes('probation')) {
      showToast('error', 'Student is not eligible because they are on academic probation.');
      return;
    }
    setEcError('');
    setExtraCreditOpen(true);
  };

  const handleCloseExtraCredit = () => {
    if (ecLoading) return;
    setExtraCreditOpen(false);
  };

  const handleEcCourseChange = (index, field, value) => {
    setEcCourses((prev) =>
      prev.map((course, i) => (i === index ? { ...course, [field]: value } : course))
    );
  };

  const addEcCourseRow = () => {
    setEcCourses((prev) => [...prev, emptyCourse()]);
  };

  const removeEcCourseRow = (index) => {
    setEcCourses((prev) => prev.filter((_, i) => i !== index));
  };

  const calculateEcTotalCost = () =>
    ecCourses.reduce((sum, c) => {
      const rate = c.isRepeated ? 1000 : 800;
      return sum + (Number(c.hours) || 0) * rate;
    }, 0);

  const handleExtraCreditSubmit = async (e) => {
    e.preventDefault();
    setEcError('');

    if (!ecRequestedHours || Number(ecRequestedHours) <= 0) {
      setEcError('Requested extra hours must be greater than zero.');
      return;
    }
    if (ecCourses.some((c) => !c.courseId.trim() || !(Number(c.hours) > 0))) {
      setEcError('Every course needs a course ID and hours greater than zero.');
      return;
    }

    setEcLoading(true);

    try {
      const payload = {
        ...(termId && { termId }),
        requestedHours: Number(ecRequestedHours),
        courses: ecCourses.map((c) => ({
          courseId: c.courseId.trim(),
          hours: Number(c.hours),
          isRepeated: Boolean(c.isRepeated),
        })),
      };

      const resultData = await requestExtraCredit(student.studentId, payload);
      setExtraCreditOpen(false);
      setEcRequestedHours(3);
      setEcCourses([emptyCourse()]);
      showToast(
        'success',
        `Extra credit requested successfully. Total Cost: EGP ${resultData?.totalCost ?? calculateEcTotalCost()}`
      );
    } catch (err) {
      const details = Object.values(getFieldErrors(err) || {}).filter(Boolean).join(' • ');
      const base = getErrorMessage(err);
      setEcError(details && !base.includes(details) ? `${base}: ${details}` : base);
    } finally {
      setEcLoading(false);
    }
  };

  const goBack = () =>
    location.key !== 'default' ? navigate(-1) : navigate('/advising-students');

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title={student?.user?.fullName ?? 'Student Details'}
        description="View student profile, preferences, and manage academic requests."
        actions={
          student && isAssignedAdvisor ? (
            <Button variant="contained" onClick={handleOpenExtraCredit}>
              Request Extra Credit
            </Button>
          ) : null
        }
      />

      <Stack direction="row" sx={{ mb: 2, justifyContent: 'space-between', alignItems: 'center' }}>
        <Button onClick={goBack}>← Back to advising students</Button>
      </Stack>

      {loading && <CircularProgress sx={{ display: 'block', mx: 'auto', my: 4 }} />}
      {error && (
        <InlineAlert severity="error" sx={{ mb: 3 }}>
          {error}
        </InlineAlert>
      )}

      {student && (
        <SectionCard title="Student Information" sx={{ mb: 3 }}>
          <Stack spacing={0.5}>
            <Field label="Student ID" value={student.studentId} />
            <Field label="GUC email" value={student.user?.email} />
            <Field label="Major" value={student.major} />
            <Field label="Current semester" value={student.currentSemester} />
            <Field label="GPA" value={student.gpa} />
            <Field label="Completed hours" value={student.completedHours} />
            <Field label="Academic standing" value={student.academicStanding} />
            <Field
              label="Advising reasons"
              value={student.advisingReasons?.length ? student.advisingReasons.join(', ') : null}
            />
            <Field
              label="Assigned advisor"
              value={
                student.advisor
                  ? `${student.advisor.fullName} (${student.advisor.email})`
                  : 'Unassigned'
              }
            />
            <Field label="Workflow status" value={student.workflowStatus} />
            <Field label="Blocking step" value={student.blockingStep} />
            <Field
              label="Last update"
              value={student.lastUpdated ? dayjs(student.lastUpdated).format('YYYY-MM-DD HH:mm') : null}
            />
          </Stack>
        </SectionCard>
      )}

      {student && (
        <SectionCard title="Scheduling Preferences">
          {prefsLoading && <CircularProgress size={24} />}
          {prefsError && <InlineAlert severity="error">{prefsError}</InlineAlert>}

          {!prefsLoading && !prefsError && prefs && !prefs.submitted && (
            <InlineAlert severity="info">
              This student has not submitted scheduling preferences. They can still receive a schedule.
            </InlineAlert>
          )}

          {!prefsLoading && !prefsError && prefs?.submitted && (
            <Stack spacing={1.5}>
              {prefs.term && (
                <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
                  {prefs.term.season} {prefs.term.academicYear}
                </Typography>
              )}
              {prefs.preferences.items.map((item) => (
                <Typography key={item.priority} variant="body2">
                  {item.priority}. {describeItem(item)}
                </Typography>
              ))}
              {prefs.preferences.note && (
                <Field label="Student's note" value={prefs.preferences.note} />
              )}
              <Field
                label="Last updated"
                value={dayjs(prefs.preferences.lastUpdated).format('YYYY-MM-DD HH:mm')}
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Preferences are not guaranteed. They cannot override mandatory courses, prerequisites,
                published offerings, capacity, timetable-clash rules, credit-hour limits or approved
                extra-hour rules.
              </Typography>
            </Stack>
          )}
        </SectionCard>
      )}

      <Dialog open={extraCreditOpen} onClose={handleCloseExtraCredit} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={handleExtraCreditSubmit} noValidate>
          <DialogTitle>Request Extra Credit Hours</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {ecError && <Alert severity="error">{ecError}</Alert>}

              <TextField
                label="Requested Extra Hours"
                type="number"
                fullWidth
                required
                slotProps={{ htmlInput: { min: 1, max: 10 } }}
                value={ecRequestedHours}
                onChange={(e) => setEcRequestedHours(e.target.value)}
              />

              <Typography variant="subtitle2" sx={{ fontWeight: 700, mt: 1 }}>
                Associated Courses
              </Typography>

              {ecCourses.map((course, index) => (
                <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <TextField
                    label="Course ID"
                    size="small"
                    required
                    fullWidth
                    value={course.courseId}
                    onChange={(e) => handleEcCourseChange(index, 'courseId', e.target.value)}
                  />
                  <TextField
                    label="Hours"
                    type="number"
                    size="small"
                    required
                    sx={{ width: 90 }}
                    slotProps={{ htmlInput: { min: 1, max: 8 } }}
                    value={course.hours}
                    onChange={(e) => handleEcCourseChange(index, 'hours', e.target.value)}
                  />
                  <TextField
                    select
                    label="Type"
                    size="small"
                    sx={{ width: 140 }}
                    value={course.isRepeated ? 'repeated' : 'new'}
                    onChange={(e) =>
                      handleEcCourseChange(index, 'isRepeated', e.target.value === 'repeated')
                    }
                  >
                    <MenuItem value="new">New (800 EGP)</MenuItem>
                    <MenuItem value="repeated">Repeated (1k EGP)</MenuItem>
                  </TextField>
                  {ecCourses.length > 1 && (
                    <IconButton color="error" onClick={() => removeEcCourseRow(index)}>
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              ))}

              <Button
                variant="outlined"
                size="small"
                onClick={addEcCourseRow}
                sx={{ alignSelf: 'flex-start', textTransform: 'none' }}
              >
                + Add another course
              </Button>

              <Box
                sx={{
                  p: 2,
                  bgcolor: 'background.default',
                  borderRadius: 1,
                  border: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <Typography variant="body2">
                  <strong>Estimated Total Cost:</strong> {calculateEcTotalCost()} EGP
                </Typography>
              </Box>
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={handleCloseExtraCredit} disabled={ecLoading}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={ecLoading}>
              {ecLoading ? <CircularProgress size={20} color="inherit" /> : 'Submit Request'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={6000}
        onClose={(_, reason) => {
          if (reason !== 'clickaway') setToast(null);
        }}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        {toast ? (
          <Alert severity={toast.severity} variant="filled" onClose={() => setToast(null)}>
            {toast.text}
          </Alert>
        ) : undefined}
      </Snackbar>
    </PageContainer>
  );
}