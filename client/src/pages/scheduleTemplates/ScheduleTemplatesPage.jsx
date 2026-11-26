import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import dayjs from 'dayjs';
import { getScheduleTemplates, getTemplateTerms } from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import { TEMPLATE_STATUS_LABELS } from '../../utils/constants';
import { newTemplatePath } from '../../utils/scheduleTemplate';
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  StatusChip,
  useUrlListState,
} from '../../ui';

// Formats a term as "2026/2027 Winter", like the other pages.
const termLabel = (t) => `${t.academicYear} ${t.season}`;

// Names a template's group for screen readers, for example "CS semester 7 group 2".
const groupName = (t) => `${t.major} semester ${t.semester} group ${t.groupNumber}`;

// Formats a date as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// REQ-028 / REQ-029: the Coordinator's standard schedule templates for normal students, per term. The term is kept
// in the URL, so a refresh or the Back button shows the same term.
export default function ScheduleTemplatesPage() {
  const navigate = useNavigate();
  const { values, setValue } = useUrlListState({ term: '' });
  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [listVersion, setListVersion] = useState(0);
  const [listResult, setListResult] = useState({ key: '', templates: [], error: '' });

  // Loads the terms; a stale response is ignored after cleanup.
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

  // The selected term comes from the URL, or the first term when the URL has none.
  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const term = terms.find((t) => t._id === values.term)?._id ?? terms[0]?._id ?? '';
  const listKey = term ? `${term}|${listVersion}` : '';

  // Loads the templates of the selected term.
  useEffect(() => {
    if (!term) return undefined;
    let active = true;
    const key = `${term}|${listVersion}`;
    getScheduleTemplates({ term })
      .then((templates) => {
        if (active) setListResult({ key, templates: templates ?? [], error: '' });
      })
      .catch((error) => {
        if (active) setListResult({ key, templates: [], error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [term, listVersion]);

  const listLoading = Boolean(listKey) && listResult.key !== listKey;
  const templates = listLoading ? [] : listResult.templates;

  const columns = [
    { key: 'major', header: 'Major', render: (t) => t.major },
    { key: 'semester', header: 'Semester', render: (t) => t.semester },
    { key: 'group', header: 'Group', render: (t) => t.groupNumber },
    {
      key: 'status',
      header: 'Status',
      render: (t) => (
        <StatusChip status={t.status} label={TEMPLATE_STATUS_LABELS[t.status] ?? undefined} />
      ),
    },
    { key: 'courses', header: 'Courses', render: (t) => t.courseCount },
    { key: 'createdBy', header: 'Created by', render: (t) => t.createdBy ?? '-' },
    { key: 'updated', header: 'Last update', render: (t) => formatDate(t.updatedAt) },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (t) => (
        <Stack spacing={0.5} sx={{ alignItems: 'flex-end' }}>
          <Button
            size="small"
            variant="outlined"
            component={RouterLink}
            to={`/schedule-templates/${t._id}/edit`}
            onClick={(e) => e.stopPropagation()}
            aria-label={
              t.inUse ? `View ${groupName(t)}, assigned to students` : `Edit ${groupName(t)}`
            }
          >
            {t.inUse ? 'View' : 'Edit'}
          </Button>
          {t.inUse && (
            <Typography variant="caption" color="text.secondary">
              Assigned to students
            </Typography>
          )}
        </Stack>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Schedule templates"
        description="The standard weekly schedule of each normal-student group, per term. Students get the published template of their group."
        actions={
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            component={RouterLink}
            to={newTemplatePath(term)}
            disabled={!term}
          >
            Create template
          </Button>
        }
      />

      {termsLoading && (
        <LoadingState
          variant="sections"
          sections={[
            { kind: 'form', fields: 1, columns: 1, title: false },
            { kind: 'table', title: false },
          ]}
        />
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

      {/* One section only, so no numbered section header (UI revamp): the content follows the page title. */}
      {term && (
        <Stack spacing={2}>
          <TextField
            select
            label="Term"
            value={term}
            onChange={(e) => setValue('term', e.target.value)}
            sx={{ minWidth: 220, maxWidth: '100%', alignSelf: 'flex-start' }}
          >
            {terms.map((t) => (
              <MenuItem key={t._id} value={t._id}>
                {termLabel(t)}
              </MenuItem>
            ))}
          </TextField>
          <DataTable
            columns={columns}
            rows={templates}
            loading={listLoading}
            error={listLoading ? '' : listResult.error}
            onRetry={() => setListVersion((v) => v + 1)}
            onRowClick={(t) => navigate(`/schedule-templates/${t._id}/edit`)}
            emptyTitle="No templates for this term yet"
            emptyDescription="Create a template for each group so its students can be given a schedule."
            emptyAction={
              <Button variant="outlined" component={RouterLink} to={newTemplatePath(term)}>
                Create template
              </Button>
            }
          />
        </Stack>
      )}
    </PageContainer>
  );
}
