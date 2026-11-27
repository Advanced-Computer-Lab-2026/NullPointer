import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MenuItem, Stack, TextField } from '@mui/material';
import {
  createScheduleTemplate,
  getTemplateOptions,
  getTemplateTerms,
} from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import ScheduleTemplateEditor from '../../components/ScheduleTemplateEditor';
import { MAJORS } from '../../utils/constants';
import { keepGroupSlots, templatesListPath } from '../../utils/scheduleTemplate';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';

const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);

// Formats a term as "2026/2027 Winter", like the other pages.
const termLabel = (t) => `${t.academicYear} ${t.season}`;

// REQ-028: the Coordinator builds the standard weekly schedule of one normal-student group. The term comes from the
// list page (?term=), and the editor below appears once the group is fully chosen.
export default function CreateScheduleTemplatePage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [searchParams] = useSearchParams();
  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [cohort, setCohort] = useState({
    term: searchParams.get('term') ?? '',
    major: '',
    semester: '',
    groupNumber: '',
  });
  const [optionsVersion, setOptionsVersion] = useState(0);
  const [loaded, setLoaded] = useState({ key: null, options: null, error: '' });

  const { term, major, semester } = cohort;
  const cohortKey = term && major && semester ? `${term}|${major}|${semester}` : null;
  const loadKey = cohortKey ? `${cohortKey}#${optionsVersion}` : null;

  // Loads the terms for the term picker; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getTemplateTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((error) => {
        if (active)
          setTermsResult({ version: termsVersion, terms: [], error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  // Loads the courses and slots of the chosen term, major and semester.
  useEffect(() => {
    if (!loadKey) return undefined;
    let active = true;
    getTemplateOptions({ term, major, semester })
      .then((list) => active && setLoaded({ key: loadKey, options: list, error: '' }))
      .catch(
        (e) => active && setLoaded({ key: loadKey, options: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [loadKey, term, major, semester]);

  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;

  // Courses belong to the cohort they were loaded for, so a stale answer is never shown.
  const isCurrent = loadKey !== null && loaded.key === loadKey;
  const options = isCurrent ? loaded.options : null;
  const optionsLoading = loadKey !== null && !isCurrent;
  const optionsError = isCurrent ? loaded.error : '';

  const groupNumber = Number(cohort.groupNumber);
  const groupValid = Number.isInteger(groupNumber) && groupNumber >= 1;

  // Courses limited to the slots of the typed group; null until the group number is valid.
  const groupOptions = useMemo(
    () => (options && groupValid ? keepGroupSlots(options, groupNumber) : null),
    [options, groupValid, groupNumber],
  );

  // Updates one cohort field. Changing term, major, semester or group number remounts the editor (its key), which
  // clears the picks.
  const setField = (field) => (e) => {
    const value = e.target.value;
    setCohort((c) => ({ ...c, [field]: value }));
  };

  // Creates the template, says so, and returns to the list of this term.
  const save = async (publish, courses) => {
    await createScheduleTemplate({
      term,
      major,
      semester: Number(semester),
      groupNumber,
      publish,
      courses,
    });
    notify.success(
      `Template for ${major} semester ${semester} group ${groupNumber} ${
        publish ? 'published' : 'saved as a draft'
      }.`,
    );
    navigate(templatesListPath(term));
  };

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Create schedule template"
        description="Build the standard weekly schedule of one normal-student group. Publish it when every course is covered."
      />

      {termsLoading && (
        <LoadingState variant="sections" sections={[{ kind: 'form', fields: 4, columns: 4 }]} />
      )}

      {!termsLoading && termsResult.error && (
        <ErrorState
          title="Could not load the terms"
          message={termsResult.error}
          onRetry={() => setTermsVersion((v) => v + 1)}
        />
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <EmptyState
          title="No academic terms yet"
          description="Templates belong to a term. The Administrator creates the terms first."
        />
      )}

      {terms.length > 0 && (
        <SectionCard step
          title="Group"
          description="Which group is this template for? The courses below follow the term, major and semester."
        >
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
            <TextField
              select
              label="Term"
              value={terms.some((t) => t._id === term) ? term : ''}
              onChange={setField('term')}
              sx={{ flex: 2 }}
            >
              {terms.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Major"
              value={major}
              onChange={setField('major')}
              sx={{ flex: 1 }}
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
              sx={{ flex: 1 }}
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
                cohort.groupNumber !== '' && !groupValid
                  ? 'Enter a whole number, 1 or more.'
                  : 'The group whose slots are listed.'
              }
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
              sx={{ flex: 1 }}
            />
          </Stack>
        </SectionCard>
      )}

      {terms.length > 0 && !cohortKey && (
        <EmptyState
          title="Choose the group first"
          description="Pick a term, major and semester to see the courses to schedule."
        />
      )}

      {optionsLoading && <LoadingState variant="list" />}

      {optionsError && (
        <ErrorState
          title="Could not load the courses"
          message={optionsError}
          onRetry={() => setOptionsVersion((v) => v + 1)}
        />
      )}

      {options && !groupValid && (
        <EmptyState
          title="Enter the study group number"
          description="Type the group number above to list that group's slots."
        />
      )}

      {groupOptions && (
        <ScheduleTemplateEditor
          key={`${cohortKey}|${groupNumber}`}
          options={groupOptions}
          groupNumber={groupNumber}
          cancelTo={templatesListPath(term)}
          onSave={save}
        />
      )}
    </PageContainer>
  );
}
