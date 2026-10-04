import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  createScheduleTemplate,
  getTemplateOptions,
  getTemplateTerms,
} from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import ScheduleTemplateEditor from '../../components/ScheduleTemplateEditor';
import { MAJORS } from '../../utils/constants';
import { keepGroupSlots } from '../../utils/scheduleTemplate';

const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);

// REQ-028: the Coordinator builds the standard weekly schedule of one normal-student group.
export default function CreateScheduleTemplatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [terms, setTerms] = useState([]);
  const [termsError, setTermsError] = useState('');
  const [cohort, setCohort] = useState({
    term: location.state?.term ?? '',
    major: '',
    semester: '',
    groupNumber: '',
  });
  const [loaded, setLoaded] = useState({ key: null, options: null, error: '' });

  const { term, major, semester } = cohort;
  const cohortKey = term && major && semester ? `${term}|${major}|${semester}` : null;

  useEffect(() => {
    getTemplateTerms()
      .then(setTerms)
      .catch((e) => setTermsError(getErrorMessage(e)));
  }, []);

  useEffect(() => {
    if (!cohortKey) return undefined;
    let active = true;
    getTemplateOptions({ term, major, semester })
      .then((list) => active && setLoaded({ key: cohortKey, options: list, error: '' }))
      .catch(
        (e) => active && setLoaded({ key: cohortKey, options: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [cohortKey, term, major, semester]);

  // Courses belong to the cohort they were loaded for, so a stale answer is never shown.
  const isCurrent = cohortKey !== null && loaded.key === cohortKey;
  const options = isCurrent ? loaded.options : null;
  const loading = cohortKey !== null && !isCurrent;
  const error = termsError || (isCurrent ? loaded.error : '');

  const groupNumber = Number(cohort.groupNumber);
  const groupValid = Number.isInteger(groupNumber) && groupNumber >= 1;

  // Courses limited to the slots of the typed group; null until the group number is valid.
  const groupOptions = useMemo(
    () => (options && groupValid ? keepGroupSlots(options, groupNumber) : null),
    [options, groupValid, groupNumber],
  );

  // Updates one cohort field. Changing term, major, semester or group number remounts the
  // editor (its key), which clears the picks.
  const setField = (field) => (e) => {
    const value = e.target.value;
    setCohort((c) => ({ ...c, [field]: value }));
  };

  // Creates the template and returns to the list with a notice for this term.
  const save = async (publish, courses) => {
    await createScheduleTemplate({
      term,
      major,
      semester: Number(semester),
      groupNumber,
      publish,
      courses,
    });
    navigate('/schedule-templates', {
      state: {
        term,
        notice: `Template for ${major} semester ${semester} group ${groupNumber} ${
          publish ? 'published' : 'saved as a draft'
        }.`,
      },
    });
  };

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          Create schedule template
        </Typography>
        <Button component={RouterLink} to="/schedule-templates" state={{ term }}>
          Back to templates
        </Button>
      </Box>

      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          Which group is this template for?
        </Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField
            select
            label="Term"
            value={term}
            onChange={setField('term')}
            sx={{ minWidth: 200 }}
          >
            {terms.map((t) => (
              <MenuItem key={t._id} value={t._id}>
                {t.season} {t.academicYear}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Major"
            value={major}
            onChange={setField('major')}
            sx={{ minWidth: 140 }}
          >
            {MAJORS.map((m) => (
              <MenuItem key={m} value={m}>
                {m}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Semester"
            value={semester}
            onChange={setField('semester')}
            sx={{ minWidth: 140 }}
          >
            {SEMESTERS.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Study group number"
            type="number"
            value={cohort.groupNumber}
            onChange={setField('groupNumber')}
            error={cohort.groupNumber !== '' && !groupValid}
            helperText={
              cohort.groupNumber !== '' && !groupValid ? 'Enter a whole number, 1 or more' : ' '
            }
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            sx={{ minWidth: 180 }}
          />
        </Stack>
      </Paper>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {(!term || !major || !semester) && !error && (
        <Alert severity="info">
          Choose a term, major and semester to see the courses to schedule.
        </Alert>
      )}
      {loading && <CircularProgress aria-label="Loading courses" />}

      {!loading && options && !groupValid && (
        <Alert severity="info">
          Enter the study group number above to list that group's slots.
        </Alert>
      )}

      {!loading && groupOptions && (
        <ScheduleTemplateEditor
          key={`${cohortKey}|${groupNumber}`}
          options={groupOptions}
          groupNumber={groupNumber}
          cancelTo="/schedule-templates"
          cancelState={{ term }}
          onSave={save}
        />
      )}
    </>
  );
}
