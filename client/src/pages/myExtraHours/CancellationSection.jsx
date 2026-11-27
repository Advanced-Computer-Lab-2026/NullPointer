import { useState } from 'react';
import { Button, Stack, TextField, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { requestCancellation, withdrawCancellation } from '../../api/myExtraHours';
import { getFieldErrors } from '../../utils/formErrors';
import {
  ConfirmDialog,
  DetailsList,
  FormDialog,
  InlineAlert,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import { formatDateTime, formatMoney } from './format';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';

const REASON_MAX = 500;

// What cancelling does, by the request's settlement status.
const EFFECT = {
  paid: (amount) => `${amount} goes back to your wallet.`,
  deferred_to_next_installment: (amount) =>
    `${amount} is removed from your next installment. Nothing is credited to your wallet.`,
};

// REQ-102 (option two, chosen by the PM): the advising student asks to cancel a paid or deferred extra-hours request
// with a reason; the Coordinator or Administrator decides. While it waits the student can withdraw it (confirmed);
// after a rejection or a withdrawal they may ask again. Shown under the settled card of the settlement page.
export default function CancellationSection({ request, onChanged }) {
  const notify = useNotify();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const { cancellation, canRequestCancellation } = request;
  if (!cancellation && !canRequestCancellation) return null;

  const amount = formatMoney(request.record?.amount ?? request.totalCost);
  const effect = EFFECT[request.settlement?.status]?.(amount);
  const pending = cancellation?.status === 'pending';
  const approved = cancellation?.status === 'approved';

  const close = () => {
    if (saving) return;
    setAsking(false);
    setReason('');
    setReasonError('');
    setFormError('');
  };

  const submit = async () => {
    const text = reason.trim();
    if (!text) {
      setReasonError('Write why you want to cancel these extra hours.');
      return;
    }
    if (text.length > REASON_MAX) {
      setReasonError(`The reason is at most ${REASON_MAX} characters.`);
      return;
    }
    setSaving(true);
    setReasonError('');
    setFormError('');
    try {
      await requestCancellation(request.id, text);
      notify.success('Cancellation requested. You will be notified of the decision.');
      setAsking(false);
      setReason('');
      onChanged();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.reason) setReasonError(fields.reason);
      else setFormError(Object.values(fields)[0] ?? getErrorMessage(err));
      notify.error('Could not send the request. Check the message in the dialog.');
    } finally {
      setSaving(false);
    }
  };

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawCancellation(request.id);
      notify.success('Cancellation request withdrawn. Your extra hours stay as they are.');
      setWithdrawOpen(false);
      onChanged();
    } catch (err) {
      notify.error(`Could not withdraw the request. ${getErrorMessage(err)}`);
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <SectionCard icon={CancelOutlinedIcon}
      title={approved ? 'Cancellation' : 'Cancel these extra hours'}
      description={
        (pending && 'Your request waits for the Coordinator or Administrator.') ||
        (approved &&
          'Your cancellation request was approved, so these extra hours are cancelled.') ||
        'If you no longer need these extra hours, ask the Coordinator or Administrator to cancel them.'
      }
      actions={
        pending ? (
          <Button variant="outlined" color="error" onClick={() => setWithdrawOpen(true)}>
            Withdraw request
          </Button>
        ) : (
          canRequestCancellation && (
            <Button variant="outlined" onClick={() => setAsking(true)}>
              Request cancellation
            </Button>
          )
        )
      }
    >
      {/* Before asking, the header and the button are enough: the dialog says what approving would do. */}
      {cancellation && (
        <Stack spacing={2}>
          {pending && (
            <InlineAlert severity="info" title="Cancellation requested">
              {`You asked on ${formatDateTime(cancellation.createdAt)}. If it is approved: ${effect ?? ''}`}
            </InlineAlert>
          )}
          {cancellation?.status === 'rejected' && (
            <InlineAlert severity="warning" title="Your cancellation request was rejected">
              {`${cancellation.decisionNote || 'No note was given.'} Your extra hours stay as they are. You can ask again.`}
            </InlineAlert>
          )}
          {cancellation?.status === 'withdrawn' && (
            <InlineAlert severity="info">
              {`You withdrew your cancellation request on ${formatDateTime(cancellation.decidedAt)}.`}
            </InlineAlert>
          )}
          {cancellation && (
            <DetailsList
              items={[
                { label: 'Request status', value: <StatusChip status={cancellation.status} /> },
                { label: 'Your reason', value: cancellation.reason },
                { label: 'Asked on', value: formatDateTime(cancellation.createdAt) },
                {
                  label: 'Decided on',
                  value: cancellation.decidedAt ? formatDateTime(cancellation.decidedAt) : '-',
                },
              ]}
            />
          )}
        </Stack>
      )}

      <FormDialog
        open={asking}
        title="Request cancellation"
        submitLabel="Send request"
        loading={saving}
        error={formError}
        onClose={close}
        onSubmit={submit}
      >
        <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
          <Typography component="li" variant="body2">
            The Coordinator or Administrator decides. Nothing changes until then.
          </Typography>
          <Typography component="li" variant="body2">
            If approved: {effect} Your {request.totalHours} extra hours are revoked and the courses
            leave a schedule that is not final yet.
          </Typography>
          <Typography component="li" variant="body2">
            You can withdraw the request while it waits.
          </Typography>
        </Stack>
        <TextField
          label="Reason"
          required
          multiline
          minRows={3}
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={Boolean(reasonError)}
          helperText={
            reasonError ||
            `Why you want to cancel, for example "I dropped the course". ${reason.trim().length}/${REASON_MAX}`
          }
        />
      </FormDialog>

      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw your cancellation request?"
        description="Your request is closed and your extra hours stay as they are. You can ask again later."
        confirmLabel="Withdraw request"
        tone="error"
        loading={withdrawing}
        onConfirm={withdraw}
        onClose={() => !withdrawing && setWithdrawOpen(false)}
      />
    </SectionCard>
  );
}
