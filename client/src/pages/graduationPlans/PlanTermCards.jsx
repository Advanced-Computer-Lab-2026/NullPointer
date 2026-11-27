import { Box, Stack, Typography } from '@mui/material';
import { DataTable, StatusChip } from '../../ui';

// The terms of a graduation plan, one card per term: "TERM 1", the season and semester, its courses and credit hours,
// then a table of its courses. A plan stores only course codes, so the page passes `coursesByCode` (code -> course
// with name, creditHours, prerequisites, status) to fill in the rest; a course it does not know shows "-".
//   detail="compact"   code, name, credit hours; the cards sit side by side (the advisor's plan page)
//   detail="detailed"  also prerequisites and status; one card per row (the Coordinator's decision dialog)
// `loading` shows the course tables as loading while the courses are fetched.

const termName = (term) => (term.semester ? `${term.season} ${term.semester}` : term.season);

const COLUMNS = {
  code: { key: 'code', header: 'Code', width: 110 },
  name: { key: 'name', header: 'Name' },
  prerequisites: {
    key: 'prerequisites',
    header: 'Prerequisites',
    render: (course) => (course.prerequisites?.length ? course.prerequisites.join(', ') : '-'),
  },
  status: {
    key: 'status',
    header: 'Status',
    width: 130,
    render: (course) => (course.status ? <StatusChip status={course.status} /> : '-'),
  },
  // 140 px keeps the "Credit hours" header on one line in the dense tables.
  creditHours: { key: 'creditHours', header: 'Credit hours', align: 'right', width: 140 },
};
const COLUMN_SETS = {
  compact: [COLUMNS.code, COLUMNS.name, COLUMNS.creditHours],
  detailed: [
    COLUMNS.code,
    COLUMNS.name,
    COLUMNS.prerequisites,
    COLUMNS.status,
    COLUMNS.creditHours,
  ],
};

const GRID = {
  compact: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))', xl: 'repeat(3, minmax(0, 1fr))' },
  detailed: { xs: '1fr' },
};

export default function PlanTermCards({
  terms = [],
  coursesByCode = new Map(),
  detail = 'compact',
  loading = false,
}) {
  const coursesOf = (term) =>
    (term.courseCodes ?? []).map((code) => {
      const course = coursesByCode.get(code);
      return {
        code,
        name: course?.name ?? '-',
        creditHours: course?.creditHours ?? '-',
        prerequisites: course?.prerequisites ?? [],
        status: course?.status ?? null,
      };
    });

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: GRID[detail] ?? GRID.compact }}>
      {terms.map((term) => {
        const count = term.courseCodes?.length ?? 0;
        return (
          <Box
            key={term.order}
            component="article"
            aria-label={`Term ${term.order}`}
            sx={{
              minWidth: 0,
              p: 2,
              borderRadius: 1,
              border: '1.5px dashed',
              borderColor: 'divider',
              bgcolor: 'background.paper',
            }}
          >
            <Stack
              direction="row"
              sx={{ mb: 1.5, gap: 1, justifyContent: 'space-between', alignItems: 'flex-end' }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="overline"
                  color="primary.main"
                  sx={{ display: 'block', lineHeight: 1.6, fontWeight: 600 }}
                >
                  {`Term ${term.order}`}
                </Typography>
                <Typography variant="h6" component="h3">
                  {termName(term)}
                </Typography>
              </Box>
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                {`${count} ${count === 1 ? 'course' : 'courses'} · ${term.creditHours ?? 0} credit hours`}
              </Typography>
            </Stack>
            <DataTable
              dense
              loading={loading}
              columns={COLUMN_SETS[detail] ?? COLUMN_SETS.compact}
              rows={coursesOf(term)}
              getRowId={(row) => row.code}
              emptyTitle="No courses in this term"
            />
          </Box>
        );
      })}
    </Box>
  );
}
