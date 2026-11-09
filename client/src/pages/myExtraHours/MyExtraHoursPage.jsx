import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@mui/material';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { getErrorMessage } from '../../api/http';
import { listMyExtraHours } from '../../api/myExtraHours';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import { formatDate, formatHours, formatMoney, termLabel } from './format';

// REQ-088 (recipe 4.1, list page): the advising student's Coordinator-approved extra-hours requests.
// The page number is kept in the URL, so a refresh or the Back button returns to the same page.
export default function MyExtraHoursPage() {
  const navigate = useNavigate();
  const { page, setPage } = useUrlListState({});
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listMyExtraHours({ page })
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) =>
        setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }),
      );
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const columns = [
    { key: 'term', header: 'Term', render: (row) => termLabel(row.term) },
    { key: 'totalHours', header: 'Extra hours', render: (row) => formatHours(row.totalHours) },
    {
      key: 'totalCost',
      header: 'Total cost',
      align: 'right',
      render: (row) => formatMoney(row.totalCost),
    },
    { key: 'decidedAt', header: 'Approved on', render: (row) => formatDate(row.decidedAt) },
    {
      key: 'settlementStatus',
      header: 'Status',
      render: (row) => <StatusChip status={row.settlementStatus} />,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Extra hours"
        description="Extra credit hours the Coordinator approved for you. Open one to see its courses and cost."
        actions={
          <Button
            variant="outlined"
            startIcon={<ReceiptLongOutlinedIcon />}
            onClick={() => navigate('/my-extra-hours/history')}
          >
            Payment history
          </Button>
        }
      />
      <SectionCard flush>
        <DataTable
          columns={columns}
          rows={state.items}
          loading={state.loading}
          error={state.error}
          onRetry={load}
          meta={state.meta}
          onPageChange={setPage}
          onRowClick={(row) => navigate(`/my-extra-hours/${row._id}`)}
          emptyTitle="No approved extra hours yet"
          emptyDescription="When the Coordinator approves an extra-hours request your advisor made for you, it appears here."
        />
      </SectionCard>
    </PageContainer>
  );
}
