import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Pagination,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { getUsers, setUserStatus } from '../../api/users';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLE_LABELS } from '../../utils/constants';

// REQ-010 (administrator): see every account and activate or deactivate it.
// Deactivating never deletes anything: the person just cannot log in until the account is activated again.
export default function UserAccountsPage() {
  const { user: me } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({ search: '', role: '', status: '' });
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ pages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0); // bump to fetch the list again
  const [confirmUser, setConfirmUser] = useState(null); // the account waiting for "Deactivate" confirmation
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getUsers({ page, ...filters })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setMeta(result.meta);
        setError('');
      })
      .catch((e) => active && setError(getErrorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [page, filters, reloadKey]);

  const changeFilter = (name, value) => {
    setLoading(true);
    setPage(1);
    setFilters((current) => ({ ...current, [name]: value }));
  };

  const handleSearch = (event) => {
    event.preventDefault();
    changeFilter('search', searchInput.trim());
  };

  const handlePage = (_event, value) => {
    setLoading(true);
    setPage(value);
  };

  const applyStatus = (account, isActive) => {
    setSaving(true);
    setSuccess('');
    setError('');
    return setUserStatus(account.id, isActive)
      .then(() => {
        setSuccess(`${account.fullName}'s account was ${isActive ? 'activated' : 'deactivated'}.`);
        setReloadKey((key) => key + 1);
      })
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => {
        setSaving(false);
        setConfirmUser(null);
      });
  };

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        User Accounts
      </Typography>

      <Stack
        component="form"
        onSubmit={handleSearch}
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ mb: 2 }}
      >
        <TextField
          size="small"
          label="Search by name or email"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          sx={{ minWidth: 260 }}
        />
        <TextField
          select
          size="small"
          label="Role"
          value={filters.role}
          onChange={(e) => changeFilter('role', e.target.value)}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="">All roles</MenuItem>
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <MenuItem key={value} value={value}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Status"
          value={filters.status}
          onChange={(e) => changeFilter('status', e.target.value)}
          sx={{ minWidth: 150 }}
        >
          <MenuItem value="">All</MenuItem>
          <MenuItem value="active">Active</MenuItem>
          <MenuItem value="inactive">Inactive</MenuItem>
        </TextField>
        <Button type="submit" variant="outlined">
          Search
        </Button>
      </Stack>

      {success && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {success}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {loading && <CircularProgress sx={{ display: 'block', my: 2 }} />}
      {!loading && !error && items.length === 0 && (
        <Alert severity="info">No accounts match your search.</Alert>
      )}

      {!loading && items.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Full name</TableCell>
                <TableCell>GUC email</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((account) => (
                <TableRow key={account.id}>
                  <TableCell>{account.fullName}</TableCell>
                  <TableCell>{account.email}</TableCell>
                  <TableCell>{ROLE_LABELS[account.role] ?? account.role}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={account.isActive ? 'Active' : 'Inactive'}
                      color={account.isActive ? 'success' : 'default'}
                    />
                  </TableCell>
                  <TableCell align="right">
                    {account.id === me?.id ? (
                      <Typography variant="caption" color="text.secondary">
                        This is you
                      </Typography>
                    ) : account.isActive ? (
                      <Button
                        size="small"
                        color="error"
                        disabled={saving}
                        onClick={() => setConfirmUser(account)}
                      >
                        Deactivate
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        disabled={saving}
                        onClick={() => applyStatus(account, true)}
                      >
                        Activate
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {meta.pages > 1 && (
        <Pagination sx={{ mt: 2 }} count={meta.pages} page={page} onChange={handlePage} />
      )}

      <Dialog open={Boolean(confirmUser)} onClose={() => !saving && setConfirmUser(null)}>
        <DialogTitle>Deactivate this account?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirmUser?.fullName} ({confirmUser?.email}) will not be able to log in. Their
            academic, scheduling and audit history is kept, and you can activate the account again
            at any time.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setConfirmUser(null)}>
            Cancel
          </Button>
          <Button color="error" disabled={saving} onClick={() => applyStatus(confirmUser, false)}>
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>
      <Box sx={{ height: 16 }} />
    </>
  );
}
