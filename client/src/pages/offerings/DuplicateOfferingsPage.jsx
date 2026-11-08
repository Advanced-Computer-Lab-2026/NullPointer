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

const termLabel = (term) => `${term.academicYear} ${term.season}`;

const offeringLabel = (offering) => {
  const course = offering?.course;
  if (typeof course === 'object') return course.code ?? course.name ?? 'Course';
  return offering?.courseCode ?? 'Course';
};

const conflictDetails = (conflict) => {
  const time = [conflict.day, conflict.startTime && conflict.endTime ? `${conflict.startTime}–${conflict.endTime}` : conflict.startTime]
    .filter(Boolean)
    .join(', ');
  const resources = [conflict.room && `Room ${conflict.room}`, ...(conflict.instructors ?? []).map((instructor) => `Instructor ${instructor}`)]
    .filter(Boolean)
    .join('; ');
  return [resources, time].filter(Boolean).join(' — ') || 'Review the copied teaching groups.';
};

const skippedReason = (reason) => (
  reason === 'already_exists_in_target' ? 'Already exists in the target term' : reason ?? 'Already exists in the target term'
);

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
    return () => { active = false; };
  }, [termsVersion]);

  const sourceTerm = termsState.terms.find((term) => term._id === sourceTermId);
  const targetTerm = termsState.terms.find((term) => term._id === targetTermId);

  const reviewCopy = (event) => {
    event.preventDefault();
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
    try {
      const nextResult = await duplicateOfferings({ sourceTermId, targetTermId });
      setResult(nextResult);
      setConfirmOpen(false);
      notify.success(`${nextResult.summary?.copied ?? nextResult.created?.length ?? 0} draft offering(s) copied.`);
    } catch (error) {
      setConfirmOpen(false);
      notify.error(getErrorMessage(error));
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
          <Button variant="outlined" startIcon={<VisibilityOutlinedIcon />} onClick={() => navigate('/offerings/view')}>
            Review offerings
          </Button>
        }
      />

      {termsState.loading && <LoadingState variant="page" />}
      {!termsState.loading && termsState.error && (
        <ErrorState title="Could not load academic terms" message={termsState.error} onRetry={loadTerms} />
      )}
      {!termsState.loading && !termsState.error && termsState.terms.length === 0 && (
        <EmptyState title="No academic terms available" description="Create the source and target academic terms before copying offerings." />
      )}

      {!termsState.loading && !termsState.error && termsState.terms.length > 0 && (
        <SectionCard title="Select terms" description="Existing target offerings are left unchanged. Only offerings missing from the target term are copied.">
          <form onSubmit={reviewCopy} noValidate>
            <Stack spacing={2}>
              <TextField
                select
                required
                label="Source academic term"
                value={sourceTermId}
                onChange={(event) => {
                  setSourceTermId(event.target.value);
                  setFieldErrors((errors) => ({ ...errors, sourceTermId: '' }));
                }}
                error={Boolean(fieldErrors.sourceTermId)}
                helperText={fieldErrors.sourceTermId || 'Choose the previous Winter, Spring or Summer term to copy.'}
                disabled={copying}
              >
                {termsState.terms.map((term) => <MenuItem key={term._id} value={term._id}>{termLabel(term)}</MenuItem>)}
              </TextField>
              <TextField
                select
                required
                label="Target academic term"
                value={targetTermId}
                onChange={(event) => {
                  setTargetTermId(event.target.value);
                  setFieldErrors((errors) => ({ ...errors, targetTermId: '' }));
                }}
                error={Boolean(fieldErrors.targetTermId)}
                helperText={fieldErrors.targetTermId || 'Copied offerings are created as unpublished drafts in this existing term.'}
                disabled={copying}
              >
                {termsState.terms.map((term) => <MenuItem key={term._id} value={term._id}>{termLabel(term)}</MenuItem>)}
              </TextField>
              <InlineAlert severity="info" title="What will be copied">
                Courses, instructors, eligible groups and lecture, tutorial and lab structures are copied. Students, assignment counts, remaining capacity, schedules, requests, publication and activity history are not copied.
              </InlineAlert>
              <Stack direction="row" spacing={1}>
                <Button type="submit" variant="contained" loading={copying} startIcon={<ContentCopyOutlinedIcon />}>
                  Copy offerings as drafts
                </Button>
                <Button variant="outlined" disabled={copying} onClick={() => navigate('/offerings/view')}>
                  Cancel
                </Button>
              </Stack>
            </Stack>
          </form>
        </SectionCard>
      )}

      {result && (
        <>
          <SectionCard title="Copy summary" description="Review all copied drafts and resolve any conflicts before publishing.">
            <DetailsList
              columns={3}
              items={[
                { label: 'Source term', value: sourceTerm ? termLabel(sourceTerm) : '-' },
                { label: 'Target term', value: targetTerm ? termLabel(targetTerm) : '-' },
                { label: 'Drafts copied', value: result.summary?.copied ?? copied.length },
                { label: 'Existing offerings skipped', value: result.summary?.skipped ?? skipped.length },
                { label: 'Conflicts flagged', value: result.summary?.conflicts ?? conflicts.length },
                { label: 'Publication', value: <StatusChip status="Draft" /> },
              ]}
            />
          </SectionCard>

          <SectionCard title="Copied drafts" description="These offerings remain unpublished until an administrator reviews and publishes them." flush>
            <DataTable
              columns={[
                { key: 'course', header: 'Course', render: offeringLabel },
                { key: 'instructors', header: 'Instructors', render: (offering) => (offering.instructors ?? []).join(', ') || '-' },
                { key: 'slots', header: 'Teaching groups', render: (offering) => offering.slots?.length ?? 0 },
                { key: 'status', header: 'Status', render: () => <StatusChip status="Draft" /> },
              ]}
              rows={copied}
              emptyTitle="No offerings were copied"
              emptyDescription="The source may have no offerings, or every course already exists in the target term."
            />
          </SectionCard>

          {skipped.length > 0 && (
            <SectionCard title="Skipped offerings" description="These offerings already exist in the target term and were not overwritten." flush>
              <DataTable
                columns={[
                  { key: 'course', header: 'Course', render: (item) => offeringLabel(item) },
                  { key: 'reason', header: 'Reason', render: (item) => skippedReason(item.reason) },
                ]}
                rows={skipped}
                emptyTitle="No skipped offerings"
              />
            </SectionCard>
          )}

          {conflicts.length > 0 && (
            <SectionCard title="Conflicts to resolve" description="Room or instructor conflicts were flagged for review; copied drafts remain unpublished." flush>
              <DataTable
                columns={[
                  { key: 'course', header: 'Course', render: (item) => offeringLabel(item) },
                  { key: 'type', header: 'Conflict', render: (item) => item.type ?? item.kind ?? 'Scheduling conflict' },
                  { key: 'details', header: 'Details', render: (item) => item.message ?? item.details ?? conflictDetails(item) },
                ]}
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
