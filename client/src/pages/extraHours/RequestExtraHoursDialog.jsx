import { useState } from 'react';
import { Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getRequestOptions, requestExtraHours } from '../../api/extraHours';
import { getFieldErrors } from '../../utils/formErrors';
import { DetailsList, EmptyState, ErrorState, FormDialog, LoadingState, useNotify } from '../../ui';
import { formatEgp } from './formatEgp';
import useRemoteData from './useRemoteData';

// REQ-083: the student's assigned Advisor picks the courses to request as extra credit hours. Hours come from the
// catalogue, "repeated" from the student's academic records and the price from the workbook rates (new 800, repeated
// 1000 EGP per hour); the server checks every rule again when the request is sent.
export default function RequestExtraHoursDialog({ open, studentId, onClose, onRequested }) {
  const notify = useNotify();
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const options = useRemoteData(
    () => (open ? getRequestOptions(studentId) : null),
    open ? `options-${studentId}` : 'closed',
  );

  const courses = options.data?.courses ?? [];
  const e = options.data?.eligibility;
  const chosen = courses.filter((c) => picked.includes(c.id));
  const hours = chosen.reduce((total, c) => total + c.hours, 0);
  const cost = chosen.reduce((total, c) => total + c.hours * c.rate, 0);
  const projected = e ? e.scheduledHours + e.otherExtraHours + hours : null;

  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const close = () => {
    if (saving) return;
    setPicked([]);
    setFormError('');
    onClose();
  };

  const submit = async () => {
    if (!picked.length) {
      setFormError('Pick at least one course.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const result = await requestExtraHours(studentId, { courseIds: picked });
      notify.success(
        `Extra hours requested: ${result.totalHours} hours, ${formatEgp(result.totalCost)}. The Coordinator was notified.`,
      );
      setPicked([]);
      onRequested?.(result);
    } catch (err) {
      const details = Object.values(getFieldErrors(err));
      setFormError(details.length > 1 ? details.join(' ') : getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      title="Request extra credit hours"
      submitLabel="Send request"
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
      maxWidth="md"
    >
      {options.loading && <LoadingState variant="list" rows={3} />}
      {options.error && <ErrorState message={options.error} onRetry={options.reload} />}
      {!options.loading && !options.error && options.data && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {options.data.student.fullName}, {options.data.term.label}. Pick the courses to add above the student&apos;s
            allowance. The Coordinator decides, then the student pays.
          </Typography>
          {e && (
            <DetailsList
              columns={2}
              items={[
                { label: 'Allowance', value: e.allowance ?? 'None for this semester' },
                { label: 'Hours already in the draft', value: e.scheduledHours },
                { label: 'Hours in other open requests', value: e.otherExtraHours },
                {
                  label: 'Limit above the allowance',
                  value: e.hoursAboveAllowanceLimit ?? 'None (graduating within one year)',
                },
              ]}
            />
          )}
          {courses.length === 0 ? (
            <EmptyState
              title="No courses to request"
              description="Every course offered this term is already in the draft, in another request, or passed."
            />
          ) : (
            <Stack>
              {courses.map((c) => (
                <FormControlLabel
                  key={c.id}
                  control={<Checkbox checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />}
                  label={`${c.code} ${c.name}: ${c.hours} hours, ${c.isRepeat ? 'repeated' : 'new'}, ${formatEgp(
                    c.hours * c.rate,
                  )}`}
                />
              ))}
            </Stack>
          )}
          <Typography variant="subtitle2">
            {chosen.length
              ? `${hours} extra hours, ${formatEgp(cost)}. Projected total: ${projected} of ${e?.maximumHours ?? 34} hours.`
              : 'No course picked yet.'}
          </Typography>
        </Stack>
      )}
    </FormDialog>
  );
}
