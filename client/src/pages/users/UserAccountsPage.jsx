import { useEffect, useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { getUsers, setUserStatus } from '../../api/users';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLE_LABELS } from '../../utils/constants';
import {
  ConfirmDialog,
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

// REQ-010 (administrator): see every account and activate or deactivate it.
// Deactivating never deletes anything: the person just cannot log in until the account is activated again.
export default function UserAccountsPage() {
  const { user: me } = useAuth();
  const notify = useNotify();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    search: '',
    role: '',
    status: '',
  });
  const [reloadKey, setReloadKey] = useState(0); // bump to fetch the list again
  // The result remembers which request it answers, so the table is "loading" until the current answer arrives.
  const [result, setResult] = useState({ key: null, items: [], meta: null, error: '' });
  const [confirmUser, setConfirmUser] = useState(null); // the account waiting for "Deactivate" confirmation
  const [savingId, setSavingId] = useState(null);

  const search = values.search.trim();
  const requestKey = JSON.stringify({
    search,
    role: values.role,
    status: values.status,
    page,
    reloadKey,
  });

  useEffect(() => {
    let active = true;
    const key = requestKey;
    const { search: q, role, status, page: p } = JSON.parse(key);
    getUsers({ page: p, search: q, role, status })
      .then(({ items, meta }) => active && setResult({ key, items, meta, error: '' }))
      .catch((e) => active && setResult({ key, items: [], meta: null, error: getErrorMessage(e) }));
    return () => {
      active = false;
    };
  }, [requestKey]);

  const loading = result.key !== requestKey;
  const reload = () => setReloadKey((k) => k + 1);

  const applyStatus = (account, isActive) => {
    setSavingId(account.id);
    return setUserStatus(account.id, isActive)
      .then(() => {
        notify.success(
          `${account.fullName}'s account was ${isActive ? 'activated' : 'deactivated'}.`,
        );
        setConfirmUser(null);
        reload();
      })
      .catch((e) => notify.error(getErrorMessage(e)))
      .finally(() => setSavingId(null));
  };

  const columns = [
    { key: 'fullName', header: 'Full name' },
    { key: 'email', header: 'GUC email' },
    { key: 'role', header: 'Role', render: (account) => ROLE_LABELS[account.role] ?? account.role },
    {
      key: 'status',
      header: 'Status',
      render: (account) => <StatusChip status={account.isActive ? 'Active' : 'Inactive'} />,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (account) => {
        if (account.id === me?.id) {
          return (
            <Typography variant="caption" color="text.secondary">
              This is you
            </Typography>
          );
        }
        return account.isActive ? (
          <Button
            size="small"
            color="error"
            disabled={savingId !== null}
            onClick={() => setConfirmUser(account)}
          >
            Deactivate
          </Button>
        ) : (
          <Button
            size="small"
            loading={savingId === account.id}
            disabled={savingId !== null}
            onClick={() => applyStatus(account, true)}
          >
            Activate
          </Button>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        count={
          loading || !result.meta
            ? undefined
            : `${result.meta.total} ${result.meta.total === 1 ? 'account' : 'accounts'}`
        }
        title="User accounts"
        description="Every account in the system. Deactivate an account to stop the person from logging in."
      />
      {/* One section only, so no numbered section header (UI revamp): the content follows the page title. */}
      <Stack spacing={2}>
        <FilterBar
          search={{
            value: values.search,
            onChange: (v) => setValue('search', v),
            placeholder: 'Search by name or email',
          }}
          filters={[
            {
              name: 'role',
              label: 'Role',
              value: values.role,
              onChange: (v) => setValue('role', v),
              options: ROLE_OPTIONS,
            },
            {
              name: 'status',
              label: 'Status',
              value: values.status,
              onChange: (v) => setValue('status', v),
              options: STATUS_OPTIONS,
            },
          ]}
          showReset={hasFilters}
          onReset={reset}
        />
        <DataTable
          fill
          columns={columns}
          rows={loading ? [] : result.items}
          getRowId={(account) => account.id}
          loading={loading}
          error={loading ? '' : result.error}
          onRetry={reload}
          meta={result.meta}
          onPageChange={setPage}
          emptyTitle={hasFilters ? 'No accounts match your search' : 'No accounts yet'}
          emptyDescription={hasFilters ? 'Try another name or email, or clear the filters.' : ''}
        />
      </Stack>

      <ConfirmDialog
        open={Boolean(confirmUser)}
        title="Deactivate this account?"
        description={
          confirmUser
            ? `${confirmUser.fullName} (${confirmUser.email}) will not be able to log in. Their academic, scheduling and audit history is kept, and you can activate the account again at any time.`
            : ''
        }
        confirmLabel="Deactivate"
        tone="error"
        loading={savingId !== null}
        onConfirm={() => applyStatus(confirmUser, false)}
        onClose={() => setConfirmUser(null)}
      />
    </PageContainer>
  );
}
