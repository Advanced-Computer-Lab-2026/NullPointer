import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import CreditCardOutlinedIcon from '@mui/icons-material/CreditCardOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { getErrorMessage } from '../../api/http';
import {
  chooseSettlementOption,
  confirmCardPayment,
  confirmDeferral,
  getMySettlement,
  payWithWallet,
  recordUnfinishedCardPayment,
  startCardPayment,
} from '../../api/myExtraHours';
import {
  APP_NAME,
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
import { forgetCheckout, goToCheckout, readCheckout, rememberCheckout } from './checkoutRedirect';
import CancellationSection from './CancellationSection';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  methodLabel,
  optionLabel,
  termLabel,
} from './format';
import { CourseCell } from '../../components/CourseCells';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';

const STEPS = ['Approved', 'Choose how to pay', 'Confirm', 'Settled'];
const AWAITING = 'awaiting_payment_choice';
const NEXT_INSTALLMENT = 'next_installment';
const PAY_NOW = 'pay_now';
const CARD_CANCELLED =
  'Card payment cancelled. Nothing was charged. You can try again when you are ready.';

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

// The server marks a card payment that WAS charged and recorded but could not settle this request (settled another way
// meanwhile, no longer approved, or a different amount) with details.cardCharged; its message then says so in full.
const cardWasCharged = (err) => Boolean(err?.response?.data?.details?.cardCharged);

// What the settled card says for each kind of record: a deferred charge (REQ-092, never called a receipt), a payment
// (REQ-091) or anything else (failed, cancelled, refunded), which never claims the hours are active.
function describeRecord(record) {
  // REQ-102: the Coordinator or Administrator refunded the payment or cancelled the deferred charge
  if (record.status === 'refunded' || (record.status === 'cancelled' && record.deferredChargeRef)) {
    const refunded = record.status === 'refunded';
    return {
      title: refunded ? 'Refunded payment' : 'Cancelled deferred charge',
      documentLabel: refunded ? 'View receipt' : 'View confirmation',
      description: refunded
        ? 'This payment was refunded to your wallet.'
        : 'This deferred charge was removed from your installment.',
      alert: {
        severity: 'info',
        text: refunded
          ? `${formatMoney(record.amount)} was refunded to your wallet. These extra hours are no longer active.`
          : 'Nothing is due for this request. These extra hours are no longer active.',
      },
      items: [
        {
          label: refunded ? 'Transaction reference' : 'Deferred-charge reference',
          value: record.transactionRef ?? record.deferredChargeRef ?? '-',
        },
        { label: 'Amount', value: formatMoney(record.amount) },
        {
          label: refunded ? 'Refunded on' : 'Cancelled on',
          value: formatDateTime(record.reversal?.at),
        },
        { label: 'Reason', value: record.reversal?.reason || '-' },
      ],
    };
  }
  if (record.status === 'deferred') {
    return {
      title: 'Deferred charge',
      documentLabel: 'View confirmation', // REQ-094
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
      documentLabel: 'View receipt', // REQ-094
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
    documentLabel: null,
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

// REQ-090, 091 and 092 (recipe 4.4, request and decision page): the advising student sees what was approved, chooses
// pay now or the next installment (the request stays "awaiting payment choice" until the choice is confirmed), then
// pays the whole amount from the wallet or by card on Stripe's page (091), or confirms a deferral (092). Stripe sends
// the student back here with ?payment=done&session_id=... (or ?payment=cancelled); the server then asks Stripe
// whether it was paid. Card details are typed only on Stripe's page.
export default function SettlementPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: request, loading, error, reload } = useRemoteData(() => getMySettlement(id), id);
  const [picked, setPicked] = useState(null); // the radio choice before it is saved; null = the saved one
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deferring, setDeferring] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [payingWallet, setPayingWallet] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [startingCard, setStartingCard] = useState(false);

  // The return from Stripe, handled once: confirm a finished payment (REQ-091), or record the card payment the student
  // left without paying as failed or cancelled (REQ-093); either way say what happened.
  const returned = searchParams.get('payment');
  const sessionId = searchParams.get('session_id');
  const [confirmingCard, setConfirmingCard] = useState(
    () =>
      (returned === 'done' && Boolean(sessionId)) ||
      (returned === 'cancelled' && Boolean(readCheckout(id))),
  );
  const handledReturn = useRef(false);
  useEffect(() => {
    if (!returned || handledReturn.current) return;
    handledReturn.current = true;
    const clearReturn = () => setSearchParams({}, { replace: true });
    const pending = readCheckout(id);
    forgetCheckout(id);
    if (returned === 'done' && sessionId) {
      confirmCardPayment(id, sessionId)
        .then(() => notify.success('Payment received. Your extra hours are now active.'))
        .catch((err) =>
          notify.error(
            cardWasCharged(err)
              ? getErrorMessage(err)
              : `Your card payment was not recorded. ${getErrorMessage(err)}`,
          ),
        )
        .finally(() => {
          setConfirmingCard(false);
          clearReturn();
          reload();
        });
      return;
    }
    if (returned === 'cancelled' && pending) {
      recordUnfinishedCardPayment(id, pending)
        .then((data) => {
          const attempt = data?.payment?.lastAttempt;
          if (data?.settlement?.status === 'paid') {
            notify.success('Payment received. Your extra hours are now active.');
          } else if (attempt?.status === 'failed') {
            notify.warning(
              `Your card payment did not go through${attempt.reason ? `: ${attempt.reason}` : '.'} Nothing was charged.`,
            );
          } else {
            notify.info(CARD_CANCELLED);
          }
        })
        .catch((err) =>
          notify.error(`Could not record the unfinished card payment. ${getErrorMessage(err)}`),
        )
        .finally(() => {
          setConfirmingCard(false);
          clearReturn();
          reload();
        });
      return;
    }
    if (returned === 'cancelled') notify.info(CARD_CANCELLED);
    clearReturn();
  }, [returned, sessionId, id, notify, reload, setSearchParams]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!request || (loading && request.id !== id))
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;

  const { settlement, nextInstallment, record, payment } = request;
  const selected = picked ?? settlement.option ?? '';
  const changed = selected !== '' && selected !== settlement.option;
  const walletCovers = payment ? payment.walletBalance >= request.totalCost : false;
  const recordView = record ? describeRecord(record) : null;

  const saveChoice = async () => {
    setSaving(true);
    try {
      await chooseSettlementOption(id, selected);
      notify.success(
        selected === NEXT_INSTALLMENT
          ? 'Choice saved. Check the installment details below, then confirm.'
          : 'Choice saved. Pay below from your wallet or with a card.',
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

  const payFromWallet = async () => {
    setPayingWallet(true);
    try {
      await payWithWallet(id);
      notify.success('Paid from your wallet. Your extra hours are now active.');
      setWalletOpen(false);
      reload();
    } catch (err) {
      notify.error(`Could not pay from your wallet. ${getErrorMessage(err)}`);
    } finally {
      setPayingWallet(false);
    }
  };

  // Leaves for Stripe's page; the button keeps spinning until the browser goes there.
  const payByCard = async () => {
    setStartingCard(true);
    try {
      const { checkoutUrl, sessionId: started } = await startCardPayment(id);
      rememberCheckout(id, started);
      goToCheckout(checkoutUrl);
    } catch (err) {
      notify.error(`Could not open the card payment. ${getErrorMessage(err)}`);
      setStartingCard(false);
    }
  };

  const courseColumns = [
    { key: 'courseCode', header: 'Course', render: (c) => <CourseCell course={c} /> },
    { key: 'hours', header: 'Credit hours', align: 'right' },
    { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
    { key: 'rate', header: 'Price per hour', align: 'right', render: (c) => formatMoney(c.rate) },
    { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Settle extra hours"
        description={`${request.totalHours} approved extra hours for ${termLabel(request.term)}, ${formatMoney(request.totalCost)}.${request.canChooseOption ? ' Choose how to pay for them.' : ''}`}
        meta={<StatusChip status={settlement.status ?? AWAITING} />}
      />

      {/* Where the request stands, right under the header (no section of its own, UI_GUIDE 2.1) */}
      <WorkflowStepper steps={STEPS} activeStep={progress(settlement)} />

      {confirmingCard && (
        <InlineAlert severity="info" title="Checking your card payment">
          Asking the payment gateway whether your payment went through. This takes a few seconds.
        </InlineAlert>
      )}

      {/* The totals are in the header; this section explains the cost course by course. */}
      <SectionCard icon={TaskAltOutlinedIcon}
        title="Approved request"
        description={`Approved on ${formatDate(request.decidedAt)}. Each course with its price per hour.`}
      >
        <Stack spacing={2}>
          <DataTable
            columns={courseColumns}
            rows={request.courses.map((course) => ({ ...course, id: course.courseCode }))}
            emptyTitle="No courses"
            emptyDescription="This request has no courses."
          />
          {request.responseNote && (
            <DetailsList items={[{ label: 'Coordinator note', value: request.responseNote }]} />
          )}
        </Stack>
      </SectionCard>

      {request.canChooseOption && (
        <SectionCard icon={PaymentsOutlinedIcon}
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
        <SectionCard icon={EventRepeatOutlinedIcon}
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

      {request.canPay && !changed && payment && !confirmingCard && (
        <SectionCard icon={CreditCardOutlinedIcon}
          title="Pay now"
          description="Pay the whole amount in one payment. Your extra hours are activated as soon as it succeeds."
        >
          <Stack spacing={2}>
            <DetailsList
              items={[
                { label: 'Amount to pay', value: formatMoney(request.totalCost) },
                { label: 'Wallet balance', value: formatMoney(payment.walletBalance) },
              ]}
            />
            {!walletCovers && (
              <InlineAlert severity="warning">
                Your wallet balance is lower than the amount. The amount cannot be split, so pay
                with a card or choose your next installment.
              </InlineAlert>
            )}
            {payment.lastAttempt && (
              <InlineAlert
                severity={payment.lastAttempt.status === 'failed' ? 'error' : 'info'}
                title={
                  payment.lastAttempt.status === 'failed'
                    ? 'Your last card payment did not go through'
                    : 'You cancelled your last card payment'
                }
              >
                {payment.lastAttempt.reason ? `${payment.lastAttempt.reason} ` : ''}
                Nothing was charged ({formatDateTime(payment.lastAttempt.at)}). You can retry the
                card payment, pay from your wallet or choose your next installment.
              </InlineAlert>
            )}
            {!payment.cardAvailable && (
              <InlineAlert severity="info">
                Card payment is not set up yet. Pay from your wallet or choose your next
                installment.
              </InlineAlert>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button
                variant="contained"
                startIcon={<AccountBalanceWalletOutlinedIcon />}
                onClick={() => setWalletOpen(true)}
                disabled={!walletCovers}
              >
                Pay from wallet
              </Button>
              <Button
                variant="outlined"
                startIcon={<CreditCardOutlinedIcon />}
                onClick={() => setCardOpen(true)}
                disabled={!payment.cardAvailable}
              >
                {payment.lastAttempt ? 'Retry card payment' : 'Pay with card'}
              </Button>
            </Stack>
            <Typography variant="body2" color="text.secondary">
              Card payments open the payment gateway&apos;s secure page. {APP_NAME} never sees or
              stores your card number or CVV.
            </Typography>
          </Stack>
        </SectionCard>
      )}

      {record && (
        <SectionCard icon={ReceiptLongOutlinedIcon}
          title={recordView.title}
          description={recordView.description}
          actions={
            <Stack direction="row" spacing={1}>
              {recordView.documentLabel && (
                <Button
                  variant="contained"
                  onClick={() => navigate(`/extra-hours-payments/${record.id}`)}
                >
                  {recordView.documentLabel}
                </Button>
              )}
              <Button variant="outlined" onClick={() => navigate('/extra-hours-payments')}>
                View payment history
              </Button>
            </Stack>
          }
        >
          <Stack spacing={2}>
            {recordView.alert && (
              <InlineAlert severity={recordView.alert.severity}>
                {recordView.alert.text}
              </InlineAlert>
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

      {/* REQ-102: ask to cancel a paid or deferred request, or follow that request */}
      {record && <CancellationSection request={request} onChanged={reload} />}

      <ConfirmDialog
        open={confirmOpen}
        title={`Add ${formatMoney(request.totalCost)} to your next installment?`}
        description={`${formatMoney(request.totalCost)} will be added to the ${nextInstallment?.label ?? 'next installment'}, due ${formatDate(nextInstallment?.dueDate)}. Your ${request.totalHours} extra hours are activated now and nothing is charged today. You cannot change this choice afterwards.`}
        confirmLabel="Confirm deferral"
        loading={deferring}
        onClose={() => setConfirmOpen(false)}
        onConfirm={defer}
      />

      <ConfirmDialog
        open={walletOpen}
        title={`Pay ${formatMoney(request.totalCost)} from your wallet?`}
        description={`${formatMoney(request.totalCost)} will be taken from your wallet, leaving ${formatMoney((payment?.walletBalance ?? 0) - request.totalCost)}. Your ${request.totalHours} extra hours are activated at once. You cannot change this choice afterwards.`}
        confirmLabel="Pay from wallet"
        loading={payingWallet}
        onClose={() => setWalletOpen(false)}
        onConfirm={payFromWallet}
      />

      <ConfirmDialog
        open={cardOpen}
        title={`Pay ${formatMoney(request.totalCost)} with a card?`}
        description="You will go to the payment gateway's secure page to enter your card. Nothing is charged until you pay there, and you come back here afterwards."
        confirmLabel="Continue to payment"
        loading={startingCard}
        onClose={() => setCardOpen(false)}
        onConfirm={payByCard}
      />
    </PageContainer>
  );
}
