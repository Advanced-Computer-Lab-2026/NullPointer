import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Box, Button, Stack } from '@mui/material';
import {
  getScheduleTemplate,
  getTemplateOptions,
  updateScheduleTemplate,
} from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import ScheduleTemplateEditor from '../../components/ScheduleTemplateEditor';
import { TEMPLATE_STATUS_LABELS } from '../../utils/constants';
import { keepGroupSlots, picksFromTemplate, templatesListPath } from '../../utils/scheduleTemplate';
import {
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';

// Start of the server's 409 message for a template in use; the other 409 is a save conflict.
const IN_USE_PREFIX = 'This template is already assigned to students';

const LOCKED_TEXT =
  'This template is already assigned to students, so it can no longer be edited. It is shown read-only.';

// The success message after saving, phrased by the status before and after the change.
function savedNotice(template, publish) {
  const wasPublished = template.status === 'published';
  let outcome = publish ? 'published' : 'saved as a draft';
  if (wasPublished) outcome = publish ? 'updated and still published' : 'moved to draft';
  return `Template for ${template.major} semester ${template.semester} group ${template.groupNumber} ${outcome}.`;
}

// REQ-029: the Coordinator changes the picked slots and the status of an existing template. A template already
// assigned to students is shown read-only.
export default function EditScheduleTemplatePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const [loadedTemplate, setLoadedTemplate] = useState({ id: null, template: null, error: '' });
  const [loadedOptions, setLoadedOptions] = useState({ key: null, options: null, error: '' });
  const [locked, setLocked] = useState({ id: null, message: '' });
  // Bumped by "Reload" or "Try again" so the template and options are fetched again.
  const [version, setVersion] = useState(0);
  const [conflict, setConflict] = useState({ key: null, message: '' });
  const loadKey = `${id}#${version}`;

  // Loads the template; a stale response is ignored after cleanup.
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

  // Loads the courses and slots of the template's term, major and semester.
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
  const isPublished = template?.status === 'published';
  const listPath = templatesListPath(termId);
  const conflictMessage = conflict.key === loadKey ? conflict.message : '';

  // Saves the new picks and status, says so, then returns to the list of this term.
  // A 409 has two meanings: students were assigned meanwhile (the page becomes read-only), or another Coordinator
  // saved first (the page stays editable and offers a reload). The editor shows the server message in both cases.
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
    notify.success(savedNotice(template, publish));
    navigate(listPath);
  };

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={readOnly ? 'View schedule template' : 'Edit schedule template'}
        description={
          readOnly
            ? 'This group template is assigned to students, so it is shown read-only.'
            : 'Change the slots of this group template, then save it as a draft or publish it.'
        }
        meta={
          template && (
            <Stack direction="row" spacing={1}>
              <StatusChip
                status={template.status}
                label={TEMPLATE_STATUS_LABELS[template.status] ?? undefined}
              />
              {readOnly && <StatusChip status="assigned" label="Assigned to students" />}
            </Stack>
          )
        }
      />

      {loading && !error && (
        <LoadingState
          variant="sections"
          sections={[
            { kind: 'details', columns: 4, rows: 1 },
            { kind: 'list', rows: 4 },
          ]}
        />
      )}

      {error && (
        <ErrorState
          title="Could not load the template"
          message={error}
          onRetry={() => setVersion((v) => v + 1)}
        />
      )}

      {template && !error && (
        <SectionCard step={!readOnly} title="Group" description="The group of a template cannot be changed.">
          <DetailsList
            columns={4}
            items={[
              {
                label: 'Term',
                value: template.term?.season
                  ? `${template.term.academicYear} ${template.term.season}`
                  : '-',
              },
              { label: 'Major', value: template.major },
              { label: 'Semester', value: template.semester },
              { label: 'Study group number', value: template.groupNumber },
            ]}
          />
        </SectionCard>
      )}

      {template && !error && (readOnly || conflictMessage || prefill?.dropped.length > 0) && (
        <Stack spacing={2}>
          {readOnly && (
            <InlineAlert severity="info">
              {lockedMessage
                ? `${lockedMessage.replace(/\.$/, '')}. It is shown read-only.`
                : LOCKED_TEXT}
            </InlineAlert>
          )}

          {conflictMessage && !readOnly && (
            <InlineAlert
              severity="warning"
              action={
                <Button color="inherit" size="small" onClick={() => setVersion((v) => v + 1)}>
                  Reload
                </Button>
              }
            >
              {conflictMessage} Reloading shows the latest saved version and discards your unsaved
              changes.
            </InlineAlert>
          )}

          {prefill?.dropped.length > 0 && (
            <InlineAlert severity="warning" title="Some saved picks are no longer available">
              {readOnly
                ? 'They are not shown below:'
                : 'They were left out below. Saving stores the template without them:'}
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {prefill.dropped.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </Box>
            </InlineAlert>
          )}
        </Stack>
      )}

      {!loading && !error && options && prefill && (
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
          cancelTo={listPath}
          onSave={save}
        />
      )}
    </PageContainer>
  );
}
