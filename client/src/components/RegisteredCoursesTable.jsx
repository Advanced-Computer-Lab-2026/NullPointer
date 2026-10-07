import {
  Box,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { SLOT_TYPE_LABELS, slotTone } from '../utils/scheduleConstants';

function Components({ types }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      {types.map((type) => (
        <Stack key={type} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box
            sx={(theme) => ({
              width: 8,
              height: 8,
              borderRadius: '50%',
              bgcolor: slotTone(theme, type).main,
            })}
          />
          <Typography variant="body2">{SLOT_TYPE_LABELS[type] ?? type}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

/**
 * REQ-032: registered courses with the credit hours of each and the total.
 * Each course's bar shows its share of the total. If `onSelect` is given, rows open the course (REQ-033).
 */
export default function RegisteredCoursesTable({ courses, totalCreditHours, onSelect }) {
  const clickable = Boolean(onSelect);

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflowX: 'auto' }}>
      <Table sx={{ minWidth: 640 }}>
        <TableHead>
          <TableRow>
            <TableCell>Course</TableCell>
            <TableCell>Components</TableCell>
            <TableCell align="right" sx={{ width: 220 }}>
              Credit hours
            </TableCell>
            {clickable && <TableCell padding="checkbox" />}
          </TableRow>
        </TableHead>
        <TableBody>
          {courses.map((c) => (
            <TableRow
              key={c.offeringId}
              hover={clickable}
              tabIndex={clickable ? 0 : undefined}
              aria-label={clickable ? `Open ${c.code} details` : undefined}
              sx={clickable ? { cursor: 'pointer' } : undefined}
              onClick={clickable ? () => onSelect(c.offeringId) : undefined}
              onKeyDown={clickable ? (e) => e.key === 'Enter' && onSelect(c.offeringId) : undefined}
            >
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {c.code}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {c.name}
                </Typography>
              </TableCell>
              <TableCell>
                <Components types={c.components} />
              </TableCell>
              <TableCell align="right">
                <Stack
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: 'center', justifyContent: 'flex-end' }}
                >
                  <Box
                    sx={(theme) => ({
                      width: 96,
                      height: 6,
                      borderRadius: 3,
                      bgcolor: alpha(theme.palette.primary.main, 0.12),
                      overflow: 'hidden',
                    })}
                    aria-hidden
                  >
                    <Box
                      sx={{
                        height: '100%',
                        width: `${totalCreditHours ? (c.creditHours / totalCreditHours) * 100 : 0}%`,
                        bgcolor: 'primary.main',
                        borderRadius: 3,
                      }}
                    />
                  </Box>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 600, minWidth: 20, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {c.creditHours}
                  </Typography>
                </Stack>
              </TableCell>
              {clickable && (
                <TableCell padding="checkbox">
                  <ChevronRightIcon color="action" />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={2} sx={{ borderBottom: 0 }}>
              <Typography color="textPrimary" sx={{ fontWeight: 700 }}>
                Total
              </Typography>
            </TableCell>
            <TableCell align="right" sx={{ borderBottom: 0 }}>
              <Typography
                color="textPrimary"
                sx={{ fontWeight: 800, fontSize: '1.125rem', fontVariantNumeric: 'tabular-nums' }}
              >
                {totalCreditHours} credit hours
              </Typography>
            </TableCell>
            {clickable && <TableCell sx={{ borderBottom: 0 }} />}
          </TableRow>
        </TableFooter>
      </Table>
    </Paper>
  );
}
