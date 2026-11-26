import { Box, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { SLOT_TYPE_LABELS, slotTone } from '../utils/scheduleConstants';
import { DataTable } from '../ui';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono, fontWeight: 600 });

function Components({ types }) {
  return (
    <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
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

// The course's share of the total credit hours, as a thin bar next to the number.
function CreditHours({ value, total }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', justifyContent: 'flex-end' }}>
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
            width: `${total ? (value / total) * 100 : 0}%`,
            bgcolor: 'primary.main',
            borderRadius: 3,
          }}
        />
      </Box>
      <Typography variant="body2" sx={(t) => ({ ...mono(t), minWidth: 20 })}>
        {value}
      </Typography>
    </Stack>
  );
}

/**
 * REQ-032: registered courses with the credit hours of each and the total.
 * Each course's bar shows its share of the total. If `onSelect` is given, rows open the course (REQ-033).
 */
export default function RegisteredCoursesTable({ courses, totalCreditHours, onSelect }) {
  const clickable = Boolean(onSelect);
  const columns = [
    {
      key: 'course',
      header: 'Course',
      render: (c) => (
        <>
          <Typography variant="body2" sx={mono}>
            {c.code}
          </Typography>
          <Typography variant="body2" color="textSecondary">
            {c.name}
          </Typography>
        </>
      ),
    },
    { key: 'components', header: 'Components', render: (c) => <Components types={c.components} /> },
    {
      key: 'creditHours',
      header: 'Credit hours',
      align: 'right',
      width: 220,
      render: (c) => <CreditHours value={c.creditHours} total={totalCreditHours} />,
    },
    ...(clickable
      ? [
          {
            key: 'open',
            header: '',
            width: 48,
            render: (c) => (
              <ChevronRightIcon color="action" aria-label={`Open ${c.code} details`} />
            ),
          },
        ]
      : []),
  ];

  return (
    <Box>
      <DataTable
        columns={columns}
        rows={courses}
        getRowId={(c) => c.offeringId}
        onRowClick={clickable ? (c) => onSelect(c.offeringId) : undefined}
        emptyTitle="No registered courses"
        emptyDescription="Courses appear here once slots are assigned."
      />
      <Stack
        direction="row"
        sx={{
          justifyContent: 'space-between',
          alignItems: 'baseline',
          px: 2,
          py: 1.5,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Typography sx={{ fontWeight: 700 }}>Total</Typography>
        <Typography variant="h6" component="p" sx={mono}>
          {totalCreditHours} credit hours
        </Typography>
      </Stack>
    </Box>
  );
}
