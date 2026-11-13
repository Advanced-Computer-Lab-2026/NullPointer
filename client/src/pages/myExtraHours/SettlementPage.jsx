import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { getErrorMessage } from '../../api/http';
import { chooseSettlementOption, confirmDeferral, getMySettlement } from '../../api/myExtraHours';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  WorkflowStepper,
  useNotify,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  methodLabel,
  optionLabel,
  termLabel,
} from './format';

const STEPS = ['Approved', 'Choose how to pay', 'Confirm', 'Settled'];
const AWAITING = 'awaiting_payment_choice';
const NEXT_INSTALLMENT = 'next_installment';
const PAY_NOW = 'pay_now';

// The two choices, with what each one means for the student.
const OPTIONS = [
  {
    value: PAY_NOW,
    label: 'Pay now',
    hint: 'Pay the full amount now from your wallet or with a card. Your extra hours are activated once the payment succeeds.',
  },
  {
    value: NEXT_INSTALLMENT,
    label: 'Add to my next installment',
    hint: 'Nothing is charged now. The amount is added to your next university installment and your extra hours are activated right away.',
  },
];

// What the settled card says for each kind of record: a deferred charge (REQ-092, never called a receipt), a payment
// (REQ-091) or anything else (failed, cancelled, refunded), which never claims the hours are active.
function describeRecord(record) {
  if (record.status === 'deferred') {
    return {
      title: 'Deferred charge',
      description: 'This is a confirmation of a deferred charge, not a payment receipt.',
      alert: {
        severity: 'success',
        text: 'Your extra hours are active. The amount is due with your next installment.',
      },
      items: [
        { label: 'Deferred-charge reference', value: record.deferredChargeRef ?? '-' },
        { label: 'Amount due', value: formatMoney(record.amount) },
        { label: 'Installment', value: record.installment?.label ?? '-' },
        { label: 'Due date', value: formatDate(record.installment?.dueDate) },
        { label: 'Confirmed on', value: formatDateTime(record.createdAt) },
      ],
    };
  }
  if (record.status === 'paid') {
    return {
      title: 'Payment',
      description: 'This request is paid in full.',
      alert: { severity: 'success', text: 'Your extra hours are active. Nothing more is due.' },
      items: [
        { label: 'Payment method', value: methodLabel(record.method) },
        { label: 'Transaction reference', value: record.transactionRef ?? '-' },
        { label: 'Amount paid', value: formatMoney(record.amount) },
        { label: 'Paid on', value: formatDateTime(record.paidAt ?? record.createdAt) },
      ],
    };
  }
  return {
    title: 'Settlement',
    description: undefined,
    alert: null,
    items: [
      { label: 'Reference', value: record.transactionRef ?? record.deferredChargeRef ?? '-' },
      { label: 'Amount', value: formatMoney(record.amount) },
      { label: 'Recorded on', value: formatDateTime(record.createdAt) },
    ],
  };
}

// Where the settlement is: no choice yet -> step 1; a saved choice -> step 2 (confirm); settled -> done.
function progress(settlement) {
  if (settlement.status !== AWAITING) return STEPS.length;
  return settlement.option ? 2 : 1;
}

// REQ-090 and REQ-092 (recipe 4.4, request and decision page): the advising student sees what was approved, chooses
// pay now or the next installment (the request stays "awaiting payment choice" until the choice is confirmed) and
// confirms a deferral, which activates the extra hours at once and never charges the wallet or a card.
export default function SettlementPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { data: request, loading, error, reload } = useRemoteData(() => getMySettlement(id), id);
  const [picked, setPicked] = useState(null); // the radio choice before it is saved; null = the saved one
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deferring, setDeferring] = useState(false);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!request || (loading && request.id !== id)) return <LoadingState />;

  const { settlement, nextInstallment, record } = request;
  const selected = picked ?? settlement.option ?? '';
  const changed = selected !== '' && selected !== settlement.option;
  const recordView = record ? describeRecord(record) : null;

  const saveChoice = async () => {
    setSaving(true);
    try {
      await chooseSettlementOption(id, selected);
      notify.success(
        selected === NEXT_INSTALLMENT
          ? 'Choice saved. Check the installment details below, then confirm.'
          : 'Choice saved. You can pay as soon as online payment is available.',
      );
      setPicked(null);
      reload();
    } catch (err) {
      notify.error(`Could not save your choice. ${getErrorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const defer = async () => {
    setDeferring(true);
    try {
      await confirmDeferral(id);
      notify.success('Added to your next installment. Your extra hours are now active.');
      setConfirmOpen(false);
      reload();
    } catch (err) {
      notify.error(`Could not confirm the deferral. ${getErrorMessage(err)}`);
    } finally {
      setDeferring(false);
    }
  };

  const courseColumns = [
    { key: 'courseCode', header: 'Course' },
    { key: 'hours', header: 'Credit hours', align: 'right' },
    { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
    { key: 'rate', header: 'Price per hour', align: 'right', render: (c) => formatMoney(c.rate) },
    { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Settle extra hours"
        description={`${request.totalHours} approved extra hours for ${termLabel(request.term)}. Choose how to pay for them.`}
        meta={<StatusChip status={settlement.status ?? AWAITING} />}
      />

      <SectionCard title="Progress">
        <WorkflowStepper steps={STEPS} activeStep={progress(settlement)} />
      </SectionCard>

      <SectionCard
        title="Approved request"
        description="The courses, credit hours and cost the Coordinator approved."
      >
        <Stack spacing={2}>
          <DataTable
            columns={courseColumns}
            rows={request.courses.map((course) => ({ ...course, id: course.courseCode }))}
            emptyTitle="No courses"
            emptyDescription="This request has no courses."
          />
          <DetailsList
            items={[
              { label: 'Total extra hours', value: request.totalHours },
              { label: 'Total cost', value: formatMoney(request.totalCost) },
              { label: 'Approved on', value: formatDate(request.decidedAt) },
              { label: 'Coordinator note', value: request.responseNote || '-' },
            ]}
          />
        </Stack>
      </SectionCard>

      {request.canChooseOption && (
        <SectionCard
          title="How do you want to pay?"
          description="Your request stays awaiting payment choice until you confirm. You can change your choice until then."
        >
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <FormControl>
              <FormLabel id="settlement-option-label">Settlement option</FormLabel>
              <RadioGroup
                aria-labelledby="settlement-option-label"
                value={selected}
                onChange={(event) => setPicked(event.target.value)}
              >
                {OPTIONS.map((option) => (
                  <FormControlLabel
                    key={option.value}
                    value={option.value}
                    control={<Radio />}
                    label={
                      <Stack sx={{ py: 0.5 }}>
                        <Typography variant="body1">{option.label}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {option.hint}
                        </Typography>
                      </Stack>
                    }
                  />
                ))}
              </RadioGroup>
            </FormControl>
            <Stack direction="row" spacing={1}>
              {changed && settlement.option && (
                <Button variant="text" onClick={() => setPicked(null)} disabled={saving}>
                  Cancel
                </Button>
              )}
              <Button
                variant={settlement.option ? 'outlined' : 'contained'}
                onClick={saveChoice}
                disabled={!changed}
                loading={saving}
              >
                Save choice
              </Button>
            </Stack>
          </Stack>
        </SectionCard>
      )}

      {request.canConfirmDeferral && !changed && nextInstallment && (
        <SectionCard
          title="Next installment"
          description="Check where the amount goes, then confirm."
          actions={
            <Button
              variant="contained"
              startIcon={<EventAvailableOutlinedIcon />}
              onClick={() => setConfirmOpen(true)}
            >
              Confirm deferral
            </Button>
          }
        >
          <Stack spacing={2}>
            <DetailsList
              items={[
                { label: 'Installment', value: nextInstallment.label },
                { label: 'Due date', value: formatDate(nextInstallment.dueDate) },
                { label: 'Amount added', value: formatMoney(request.totalCost) },
                { label: 'Charged now', value: formatMoney(0) },
              ]}
            />
            <InlineAlert severity="info">
              Your extra hours are activated as soon as you confirm. Nothing is taken from your
              wallet or card.
            </InlineAlert>
          </Stack>
        </SectionCard>
      )}

      {request.canChooseOption && settlement.option === PAY_NOW && !changed && (
        <SectionCard title="Pay now">
          <InlineAlert severity="info" title="Online payment is not available yet">
            Paying from your wallet or with a card will open here. Until then, you can switch to
            your next installment above.
          </InlineAlert>
        </SectionCard>
      )}

      {record && (
        <SectionCard
          title={recordView.title}
          description={recordView.description}
          actions={
            <Button variant="outlined" onClick={() => navigate('/extra-hours-payments')}>
              View payment history
            </Button>
          }
        >
          <Stack spacing={2}>
            {recordView.alert && (
              <InlineAlert severity={recordView.alert.severity}>{recordView.alert.text}</InlineAlert>
            )}
            <DetailsList
              items={[
                { label: 'Status', value: <StatusChip status={record.status} /> },
                { label: 'Settlement option', value: optionLabel(settlement.option) },
                ...recordView.items,
              ]}
            />
          </Stack>
        </SectionCard>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Add ${formatMoney(request.totalCost)} to your next installment?`}
        description={`${formatMoney(request.totalCost)} will be added to the ${nextInstallment?.label ?? 'next installment'}, due ${formatDate(nextInstallment?.dueDate)}. Your ${request.totalHours} extra hours are activated now and nothing is charged today. You cannot change this choice afterwards.`}
        confirmLabel="Confirm deferral"
        loading={deferring}
        onClose={() => setConfirmOpen(false)}
        onConfirm={defer}
      />
    </PageContainer>
  );
}
