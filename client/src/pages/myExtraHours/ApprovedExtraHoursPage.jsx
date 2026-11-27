import { useNavigate } from 'react-router-dom';
import { listMyApprovedRequests } from '../../api/myExtraHours';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatDate, formatMoney, optionLabel, termLabel } from './format';
import { courseCodesText } from '../../utils/courseCodes';

// REQ-090 (recipe 4.1, list page): the advising student's approved extra-hours requests and where each settlement
// stands. A row opens the request, where the student chooses pay now or the next installment.
export default function ApprovedExtraHoursPage() {
  const navigate = useNavigate();
  const { page, setPage } = useUrlListState({});
  const { data, loading, error, reload } = useRemoteData(
    () => listMyApprovedRequests({ page }),
    page,
  );

  const columns = [
    { key: 'term', header: 'Term', render: (row) => termLabel(row.term) },
    {
      key: 'courses',
      header: 'Courses',
      // codes only, to keep the rows short; the request page names each course
      render: (row) => courseCodesText(row.courses.map((course) => course.courseCode)),
    },
    { key: 'totalHours', header: 'Extra hours', align: 'right' },
    {
      key: 'totalCost',
      header: 'Total cost',
      align: 'right',
      render: (row) => formatMoney(row.totalCost),
    },
    { key: 'decidedAt', header: 'Approved on', render: (row) => formatDate(row.decidedAt) },
    { key: 'option', header: 'Your choice', render: (row) => optionLabel(row.settlement.option) },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusChip status={row.settlement.status ?? 'awaiting_payment_choice'} />,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Settle extra hours"
        description="Your approved extra hours. Open one to pay now or add it to your next installment."
      />
      <SectionCard flush>
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          loading={loading}
          error={error}
          onRetry={reload}
          meta={data?.meta ?? null}
          onPageChange={setPage}
          onRowClick={(row) => navigate(`/extra-hours-settlement/${row.id}`)}
          emptyTitle="No approved extra hours"
          emptyDescription="When the Coordinator approves extra hours for you, they appear here so you can choose how to pay."
        />
      </SectionCard>
    </PageContainer>
  );
}
