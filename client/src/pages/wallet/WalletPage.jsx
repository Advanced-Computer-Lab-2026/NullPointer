import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button } from '@mui/material';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import CallReceivedOutlinedIcon from '@mui/icons-material/CallReceivedOutlined';
import CallMadeOutlinedIcon from '@mui/icons-material/CallMadeOutlined';
import { getMyWallet } from '../../api/wallets';
import {
  DataTable,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatDateTime, formatMoney } from '../myExtraHours/format';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

const PAGE_SIZE = 10;

// Where a transaction's related record opens: a payment or refund opens its receipt (REQ-094), a request its
// settlement page (REQ-090).
const RELATED = {
  FinancialRecord: { label: 'View payment', path: (id) => `/extra-hours-payments/${id}` },
  ExtraHoursRequest: { label: 'View request', path: (id) => `/extra-hours-settlement/${id}` },
};

const sumOf = (transactions, type) =>
  transactions
    .filter((t) => t.type === type)
    .reduce((total, t) => total + Number(t.amount || 0), 0);

// REQ-089 (recipe 4.5 dashboard + 4.1 list): the advising student's wallet balance and its history of refund credits
// and payment debits, each with the amount, the date, the related request or payment and the resulting balance.
export default function WalletPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const { data: wallet, loading, error, reload } = useRemoteData(getMyWallet, 'wallet');

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!wallet) return <LoadingState sections={[{ kind: 'stats', count: 3 }, 'table']} />;

  const transactions = wallet.transactions ?? [];
  const pages = Math.ceil(transactions.length / PAGE_SIZE);
  const current = Math.min(page, Math.max(pages, 1));
  const rows = transactions.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const columns = [
    { key: 'createdAt', header: 'Date', render: (t) => formatDateTime(t.createdAt) },
    {
      key: 'type',
      header: 'Type',
      render: (t) => (t.type === 'credit' ? 'Refund (credit)' : 'Payment (debit)'),
    },
    { key: 'description', header: 'Description', render: (t) => t.description || '-' },
    {
      key: 'related',
      header: 'Related request or payment',
      render: (t) => {
        const related = RELATED[t.related?.kind];
        if (!related || !t.related?.id) return '-';
        return (
          <Button size="small" onClick={() => navigate(related.path(t.related.id))}>
            {related.label}
          </Button>
        );
      },
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (t) => (
        <Box
          component="span"
          sx={{ color: t.type === 'credit' ? 'success.main' : 'error.main', fontWeight: 600 }}
        >
          {t.type === 'credit' ? '+' : '-'}
          {formatMoney(t.amount)}
        </Box>
      ),
    },
    {
      key: 'balanceAfter',
      header: 'Resulting balance',
      align: 'right',
      render: (t) => formatMoney(t.balanceAfter),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="My wallet"
        description="Your wallet balance and every refund credit and payment debit, newest first."
      />

      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
        }}
      >
        <StatCard
          label="Current balance"
          value={formatMoney(wallet.balance)}
          hint="Available to pay approved extra hours"
          icon={AccountBalanceWalletOutlinedIcon}
          tone="primary"
        />
        <StatCard
          label="Refunded to you"
          value={formatMoney(sumOf(transactions, 'credit'))}
          hint="All refund credits"
          icon={CallReceivedOutlinedIcon}
          tone="success"
        />
        <StatCard
          label="Paid from wallet"
          value={formatMoney(sumOf(transactions, 'debit'))}
          hint="All payment debits"
          icon={CallMadeOutlinedIcon}
          tone="secondary"
        />
      </Box>

      <SectionCard icon={ReceiptLongOutlinedIcon}
        title="Transaction history"
        description="Refund credits and payment debits, with the balance after each one."
        flush
      >
        <DataTable
          columns={columns}
          rows={rows}
          loading={loading && !transactions.length}
          meta={pages > 1 ? { page: current, pages, total: transactions.length } : undefined}
          onPageChange={setPage}
          emptyTitle="No wallet transactions yet"
          emptyDescription="Refunds you receive and payments you make from your wallet appear here."
        />
      </SectionCard>
    </PageContainer>
  );
}
