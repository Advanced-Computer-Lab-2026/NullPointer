import { useEffect, useState } from 'react';
import {
  Alert,
  CircularProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { getMyWallet } from '../../api/wallets';
import { getErrorMessage } from '../../api/http';

const formatMoney = (value) => `${value.toLocaleString('en-US')} EGP`;

// REQ-089: the advising student's wallet balance and transaction history (refund credits, payment debits).
export default function WalletPage() {
  const [wallet, setWallet] = useState(null); // { balance, transactions } once loaded
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getMyWallet()
      .then((data) => active && setWallet(data))
      .catch((e) => active && setError(getErrorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        My Wallet
      </Typography>

      {loading && <CircularProgress sx={{ display: 'block', my: 2 }} />}
      {error && <Alert severity="error">{error}</Alert>}

      {wallet && (
        <>
          <Paper sx={{ p: 3, mb: 3, maxWidth: 360 }}>
            <Typography variant="body2" color="text.secondary">
              Current balance
            </Typography>
            <Typography variant="h4" component="p">
              {formatMoney(wallet.balance)}
            </Typography>
          </Paper>

          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Transaction history
          </Typography>

          {wallet.transactions.length === 0 ? (
            <Alert severity="info">You have no wallet transactions yet.</Alert>
          ) : (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Related request or payment</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell align="right">Resulting balance</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {wallet.transactions.map((t) => {
                    const isCredit = t.type === 'credit';
                    return (
                      <TableRow key={t._id}>
                        <TableCell>{dayjs(t.createdAt).format('YYYY-MM-DD HH:mm')}</TableCell>
                        <TableCell>{isCredit ? 'Refund (credit)' : 'Payment (debit)'}</TableCell>
                        <TableCell>{t.description}</TableCell>
                        <TableCell
                          align="right"
                          sx={{ color: isCredit ? 'success.main' : 'error.main', fontWeight: 600 }}
                        >
                          {isCredit ? '+' : '-'}
                          {formatMoney(t.amount)}
                        </TableCell>
                        <TableCell align="right">{formatMoney(t.balanceAfter)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </>
      )}
    </>
  );
}
