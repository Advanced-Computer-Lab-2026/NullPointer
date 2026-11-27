import { useCallback, useEffect, useState } from 'react';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useNavigate } from 'react-router-dom';
import { duplicateOfferings } from '../../api/offeringDuplication';
import { getErrorMessage } from '../../api/http';
import { getTerms } from '../../api/terms';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import SkipNextOutlinedIcon from '@mui/icons-material/SkipNextOutlined';
import SummarizeOutlinedIcon from '@mui/icons-material/SummarizeOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';

const termLabel = (term) => `${term.academicYear} ${term.season}`;

const courseLabel = (item) => item.course?.code ?? 'Course';

const conflictDetails = (conflict) => {
  const clash =
    conflict.type === 'room'
      ? `Room ${conflict.room}`
      : `Instructor ${(conflict.instructors ?? []).join(', ')}`;
  return `${clash} clashes with ${conflict.againstCourse?.code ?? 'another course'} on ${conflict.day}, ${conflict.startTime}–${conflict.endTime}`;
};

const skippedReason = () => 'Already exists in the target term';

// REQ-024: Administrators copy a past term's offering structures into an existing target term.
export default function DuplicateOfferingsPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [termsState, setTermsState] = useState({ loading: true, terms: [], error: '' });
  const [termsVersion, setTermsVersion] = useState(0);
  const [sourceTermId, setSourceTermId] = useState('');
  const [targetTermId, setTargetTermId] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState(null);

  const loadTerms = useCallback(() => {
    setTermsState((state) => ({ ...state, loading: true, error: '' }));
    setTermsVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    let active = true;
    getTerms()
      .then((terms) => {
        if (active) setTermsState({ loading: false, terms, error: '' });
      })
      .catch((error) => {
        if (active) setTermsState({ loading: false, terms: [], error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  const sourceTerm = termsState.terms.find((term) => term._id === sourceTermId);
  const targetTerm = termsState.terms.find((term) => term._id === targetTermId);

  // The source must start before the target, so each list only offers terms that fit the other choice.
  const sourceOptions = termsState.terms.filter(
    (term) => !targetTerm || new Date(term.termStart) < new Date(targetTerm.termStart),
  );
  const targetOptions = termsState.terms.filter(
    (term) => !sourceTerm || new Date(term.termStart) > new Date(sourceTerm.termStart),
  );

  const reviewCopy = (event) => {
    event.preventDefault();
    setSubmitError('');
    const errors = {};
    if (!sourceTermId) errors.sourceTermId = 'Choose the term to copy from.';
    if (!targetTermId) errors.targetTermId = 'Choose the target term.';
    if (sourceTermId && sourceTermId === targetTermId) {
      errors.targetTermId = 'Choose a different target term.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) setConfirmOpen(true);
  };

  const copyOfferings = async () => {
    setCopying(true);
    setSubmitError('');
    try {
      const nextResult = await duplicateOfferings({ sourceTermId, targetTermId });
      setResult(nextResult);
      setConfirmOpen(false);
      notify.success(
        `${nextResult.summary?.copied ?? nextResult.created?.length ?? 0} draft offering(s) copied.`,
      );
    } catch (error) {
      setConfirmOpen(false);
      const message = getErrorMessage(error);
      setSubmitError(message);
      notify.error(message);
    } finally {
      setCopying(false);
    }
  };

  const copied = result?.created ?? [];
  const skipped = result?.skipped ?? [];
  const conflicts = result?.conflicts ?? [];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Duplicate course offerings"
        description="Copy course offering structures into another term as unpublished drafts. Review and publish them before scheduling uses them."
        actions={
          <Button
            variant="outlined"
            startIcon={<VisibilityOutlinedIcon />}
            onClick={() => navigate('/offerings/view')}
          >
            Review offerings
          </Button>
        }
      />

      {termsState.loading && (
        <LoadingState
          variant="sections"
          sections={[
            { kind: 'form', fields: 2 },
            { kind: 'list', rows: 3 },
          ]}
        />
      )}
      {!termsState.loading && termsState.error && (
        <ErrorState
          title="Could not load academic terms"
          message={termsState.error}
          onRetry={loadTerms}
        />
      )}
      {!termsState.loading && !termsState.error && termsState.terms.length === 0 && (
        <EmptyState
          title="No academic terms available"
          description="Create the source and target academic terms before copying offerings."
        />
      )}

      {!termsState.loading && !termsState.error && termsState.terms.length > 0 && (
        <SectionCard icon={DateRangeOutlinedIcon}
          title="Select terms"
          description="Existing target offerings are left unchanged. Only offerings missing from the target term are copied."
        >
          <form onSubmit={reviewCopy} noValidate>
            <Stack spacing={2}>
              <TextField
                select
                required
                label="Source academic term"
                value={sourceTermId}
                onChange={(event) => {
                  setSourceTermId(event.target.value);
                  setSubmitError('');
                  setFieldErrors((errors) => ({ ...errors, sourceTermId: '' }));
                }}
                error={Boolean(fieldErrors.sourceTermId)}
                helperText={
                  fieldErrors.sourceTermId ||
                  'Choose the previous Winter, Spring or Summer term to copy.'
                }
                disabled={copying}
              >
                {sourceOptions.map((term) => (
                  <MenuItem key={term._id} value={term._id}>
                    {termLabel(term)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                required
                label="Target academic term"
                value={targetTermId}
                onChange={(event) => {
                  setTargetTermId(event.target.value);
                  setSubmitError('');
                  setFieldErrors((errors) => ({ ...errors, targetTermId: '' }));
                }}
                error={Boolean(fieldErrors.targetTermId)}
                helperText={
                  fieldErrors.targetTermId ||
                  'Copied offerings are created as unpublished drafts in this existing term.'
                }
                disabled={copying}
              >
                {targetOptions.map((term) => (
                  <MenuItem key={term._id} value={term._id}>
                    {termLabel(term)}
                  </MenuItem>
                ))}
              </TextField>
              {submitError && (
                <InlineAlert severity="error" title="Could not copy offerings">
                  {submitError}
                </InlineAlert>
              )}
              <InlineAlert severity="info" title="What will be copied">
                Courses, instructors, eligible groups and lecture, tutorial and lab structures are
                copied. Students, assignment counts, remaining capacity, schedules, requests,
                publication and activity history are not copied.
              </InlineAlert>
              <Stack direction="row" spacing={1}>
                <Button
                  type="submit"
                  variant="contained"
                  loading={copying}
                  startIcon={<ContentCopyOutlinedIcon />}
                >
                  Copy offerings as drafts
                </Button>
                <Button
                  variant="outlined"
                  disabled={copying}
                  onClick={() => navigate('/offerings/view')}
                >
                  Cancel
                </Button>
              </Stack>
            </Stack>
          </form>
        </SectionCard>
      )}

      {result && (
        <>
          <SectionCard icon={SummarizeOutlinedIcon}
            title="Copy summary"
            description="Review all copied drafts and resolve any conflicts before publishing."
          >
            <DetailsList
              columns={3}
              items={[
                { label: 'Source term', value: sourceTerm ? termLabel(sourceTerm) : '-' },
                { label: 'Target term', value: targetTerm ? termLabel(targetTerm) : '-' },
                { label: 'Drafts copied', value: result.summary?.copied ?? copied.length },
                {
                  label: 'Existing offerings skipped',
                  value: result.summary?.skipped ?? skipped.length,
                },
                {
                  label: 'Conflicts flagged',
                  value: result.summary?.conflicts ?? conflicts.length,
                },
                { label: 'Publication', value: <StatusChip status="Draft" /> },
              ]}
            />
          </SectionCard>

          <SectionCard icon={ContentCopyOutlinedIcon}
            title="Copied drafts"
            description="These offerings remain unpublished until an administrator reviews and publishes them."
            flush
          >
            <DataTable
              columns={[
                { key: 'course', header: 'Course', render: courseLabel },
                {
                  key: 'instructors',
                  header: 'Instructors',
                  render: (offering) => (offering.instructors ?? []).join(', ') || '-',
                },
                {
                  key: 'slots',
                  header: 'Teaching groups',
                  render: (offering) => offering.slots?.length ?? 0,
                },
                { key: 'status', header: 'Status', render: () => <StatusChip status="Draft" /> },
              ]}
              rows={copied}
              emptyTitle="No offerings were copied"
              emptyDescription="The source may have no offerings, or every course already exists in the target term."
            />
          </SectionCard>

          {skipped.length > 0 && (
            <SectionCard icon={SkipNextOutlinedIcon}
              title="Skipped offerings"
              description="These offerings already exist in the target term and were not overwritten."
              flush
            >
              <DataTable
                columns={[
                  { key: 'course', header: 'Course', render: courseLabel },
                  { key: 'reason', header: 'Reason', render: skippedReason },
                ]}
                getRowId={(item) => item.course.id}
                rows={skipped}
                emptyTitle="No skipped offerings"
              />
            </SectionCard>
          )}

          {conflicts.length > 0 && (
            <SectionCard icon={WarningAmberOutlinedIcon}
              title="Conflicts to resolve"
              description="Room or instructor conflicts were flagged for review; copied drafts remain unpublished."
              flush
            >
              <DataTable
                columns={[
                  { key: 'course', header: 'Course', render: courseLabel },
                  {
                    key: 'type',
                    header: 'Conflict',
                    render: (item) => (item.type === 'room' ? 'Room' : 'Instructor'),
                  },
                  { key: 'details', header: 'Details', render: conflictDetails },
                  {
                    key: 'action',
                    header: 'Action',
                    render: (item) => (
                      <Button
                        variant="outlined"
                        size="small"
                        onClick={() => navigate(`/offerings/view/${item.offeringId}`)}
                      >
                        View and edit offering
                      </Button>
                    ),
                  },
                ]}
                getRowId={(item) =>
                  `${item.offeringId}-${item.type}-${item.againstCourse.id}-${item.day}-${item.startTime}-${item.room ?? item.instructors.join()}`
                }
                rows={conflicts}
                emptyTitle="No conflicts found"
              />
            </SectionCard>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Copy offerings as drafts?"
        description={`Offerings from ${sourceTerm ? termLabel(sourceTerm) : 'the selected source term'} will be copied into ${targetTerm ? termLabel(targetTerm) : 'the selected target term'} as unpublished drafts. Existing target offerings will be skipped and conflicts will be flagged for review.`}
        confirmLabel="Copy offerings"
        loading={copying}
        onClose={() => setConfirmOpen(false)}
        onConfirm={copyOfferings}
      />
    </PageContainer>
  );
}
