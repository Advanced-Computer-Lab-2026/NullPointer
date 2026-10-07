import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Chip,
  CircularProgress,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import {
  getScheduleTemplate,
  getTemplateOptions,
  updateScheduleTemplate,
} from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import ScheduleTemplateEditor from '../../components/ScheduleTemplateEditor';
import { TEMPLATE_STATUS_LABELS } from '../../utils/constants';
import { keepGroupSlots, picksFromTemplate } from '../../utils/scheduleTemplate';

// Start of the server's 409 message for a template in use; the other 409 is a save conflict.
const IN_USE_PREFIX = 'This template is already assigned to students';

const LOCKED_TEXT =
  'This template is already assigned to students, so it can no longer be edited. It is shown read-only.';

// One read-only cohort value (term, major, semester or group) with its label.
function FixedField({ label, value }) {
  return (
    <Box sx={{ minWidth: 120 }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography variant="body1">{value}</Typography>
    </Box>
  );
}

// Notice shown on the list after saving, phrased by the status before and after the change.
function savedNotice(template, publish) {
  const wasPublished = template.status === 'published';
  let outcome = publish ? 'published' : 'saved as a draft';
  if (wasPublished) outcome = publish ? 'updated and still published' : 'moved to draft';
  return `Template for ${template.major} semester ${template.semester} group ${template.groupNumber} ${outcome}.`;
}

// REQ-029: the Coordinator changes the picked slots and the status of an existing template.
export default function EditScheduleTemplatePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loadedTemplate, setLoadedTemplate] = useState({ id: null, template: null, error: '' });
  const [loadedOptions, setLoadedOptions] = useState({ key: null, options: null, error: '' });
  const [locked, setLocked] = useState({ id: null, message: '' });
  // Bumped by "Reload" so the template and options are fetched again after a conflict.
  const [version, setVersion] = useState(0);
  const [conflict, setConflict] = useState({ key: null, message: '' });
  const loadKey = `${id}#${version}`;

  useEffect(() => {
    let active = true;
    getScheduleTemplate(id)
      .then((template) => active && setLoadedTemplate({ id: loadKey, template, error: '' }))
      .catch(
        (e) =>
          active && setLoadedTemplate({ id: loadKey, template: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [id, loadKey]);

  // The template belongs to the id and reload it was loaded for, so a stale answer is never shown.
  const templateCurrent = loadedTemplate.id === loadKey;
  const template = templateCurrent ? loadedTemplate.template : null;
  const termId = template ? String(template.term?._id ?? template.term) : '';
  const major = template?.major;
  const semester = template?.semester;
  const cohortKey = template ? `${termId}|${major}|${semester}#${version}` : null;

  useEffect(() => {
    if (!cohortKey) return undefined;
    let active = true;
    getTemplateOptions({ term: termId, major, semester })
      .then((list) => active && setLoadedOptions({ key: cohortKey, options: list, error: '' }))
      .catch(
        (e) =>
          active && setLoadedOptions({ key: cohortKey, options: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [cohortKey, termId, major, semester]);

  const optionsCurrent = cohortKey !== null && loadedOptions.key === cohortKey;
  const rawOptions = optionsCurrent ? loadedOptions.options : null;
  // Only the slots of the template's own group are listed and used.
  const options = useMemo(
    () => (rawOptions && template ? keepGroupSlots(rawOptions, template.groupNumber) : null),
    [rawOptions, template],
  );
  const loading = !templateCurrent || (cohortKey !== null && !optionsCurrent);
  const error =
    (templateCurrent ? loadedTemplate.error : '') || (optionsCurrent ? loadedOptions.error : '');

  const prefill = useMemo(
    () => (template && options ? picksFromTemplate(template, options) : null),
    [template, options],
  );

  const lockedMessage = locked.id === id ? locked.message : '';
  const readOnly = Boolean(template?.inUse) || Boolean(lockedMessage);
  // The key below remounts the editor when the page locks, so it shows the saved picks again.
  const isPublished = template?.status === 'published';
  const listState = termId ? { term: termId } : undefined;

  const conflictMessage = conflict.key === loadKey ? conflict.message : '';

  // Saves the new picks and status, then returns to the list with a notice for this term.
  // A 409 has two meanings: students were assigned meanwhile (the page becomes read-only), or
  // another Coordinator saved first (the page stays editable and offers a reload).
  // The editor shows the server message in its error alert in both cases.
  const save = async (publish, courses) => {
    try {
      await updateScheduleTemplate(id, { courses, publish });
    } catch (e) {
      if (e.response?.status === 409) {
        const message = getErrorMessage(e);
        if (message.startsWith(IN_USE_PREFIX)) setLocked({ id, message });
        else setConflict({ key: loadKey, message });
      }
      throw e;
    }
    navigate('/schedule-templates', {
      state: { term: termId, notice: savedNotice(template, publish) },
    });
  };

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          {readOnly ? 'View schedule template' : 'Edit schedule template'}
        </Typography>
        <Button component={RouterLink} to="/schedule-templates" state={listState}>
          Back to templates
        </Button>
      </Box>

      {loading && !error && <CircularProgress aria-label="Loading template" />}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {template && (
        <Paper sx={{ p: 2, mb: 2 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap', rowGap: 1 }}
          >
            <Typography variant="subtitle2" component="h2" sx={{ flexGrow: 1 }}>
              Group (cannot be changed)
            </Typography>
            <Chip
              size="small"
              label={`Status: ${TEMPLATE_STATUS_LABELS[template.status] ?? template.status}`}
              color={isPublished ? 'success' : 'default'}
            />
            {readOnly && <Chip size="small" label="Assigned to students" color="info" />}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1, sm: 4 }}>
            <FixedField
              label="Term"
              value={
                template.term?.season
                  ? `${template.term.season} ${template.term.academicYear}`
                  : '—'
              }
            />
            <FixedField label="Major" value={template.major} />
            <FixedField label="Semester" value={template.semester} />
            <FixedField label="Study group number" value={template.groupNumber} />
          </Stack>
        </Paper>
      )}

      {template && readOnly && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {lockedMessage
            ? `${lockedMessage.replace(/\.$/, '')}. It is shown read-only.`
            : LOCKED_TEXT}
        </Alert>
      )}

      {conflictMessage && !readOnly && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => setVersion((v) => v + 1)}>
              Reload
            </Button>
          }
        >
          {conflictMessage} Reloading shows the latest saved version and discards your unsaved
          changes.
        </Alert>
      )}

      {prefill?.dropped.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <AlertTitle>Some saved picks are no longer available</AlertTitle>
          {readOnly
            ? 'They are not shown below:'
            : 'They were left out below. Saving stores the template without them:'}
          <List dense disablePadding>
            {prefill.dropped.map((note) => (
              <ListItem key={note} disableGutters>
                <ListItemText primary={note} />
              </ListItem>
            ))}
          </List>
        </Alert>
      )}

      {!loading && options && prefill && (
        <ScheduleTemplateEditor
          key={`${id}|${cohortKey}|${readOnly ? 'locked' : 'open'}`}
          options={options}
          groupNumber={template.groupNumber}
          initialPicks={prefill.picks}
          readOnly={readOnly}
          draftLabel={isPublished ? 'Move to draft' : 'Save as draft'}
          publishLabel={isPublished ? 'Save and keep published' : 'Publish'}
          actionsNote={
            isPublished ? 'Move to draft saves your changes and sets the status back to Draft.' : ''
          }
          cancelTo="/schedule-templates"
          cancelState={listState}
          onSave={save}
        />
      )}
    </>
  );
}
