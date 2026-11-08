import {
  Box,
  Pagination,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';

// The only table pages use. It handles loading (skeleton rows), error (with retry), empty and server pagination.
//   columns = [{ key: 'name', header: 'Name', render: (row) => row.name, align: 'left', width: 200 }]
//   <DataTable columns={columns} rows={items} getRowId={(r) => r._id} loading={loading} error={error} onRetry={reload}
//              meta={{ page, pages, total }} onPageChange={setPage} onRowClick={(row) => navigate(...)}
//              emptyTitle="No students" emptyDescription="..." emptyAction={<Button>...</Button>} />
export default function DataTable({
  columns,
  rows = [],
  getRowId = (row) => row._id ?? row.id,
  loading = false,
  error,
  onRetry,
  meta,
  onPageChange,
  onRowClick,
  emptyTitle = 'No results',
  emptyDescription = 'Try changing your search or filters.',
  emptyAction,
  dense = false,
  caption,
}) {
  if (error)
    return <ErrorState message={typeof error === 'string' ? error : undefined} onRetry={onRetry} />;

  const showEmpty = !loading && rows.length === 0;
  return (
    <Box>
      <TableContainer sx={{ maxHeight: { md: '65vh' } }}>
        <Table stickyHeader size={dense ? 'small' : 'medium'} aria-busy={loading}>
          {caption && (
            <caption style={{ captionSide: 'top', textAlign: 'left' }}>{caption}</caption>
          )}
          <TableHead>
            <TableRow>
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  align={column.align ?? 'left'}
                  sx={{ width: column.width }}
                >
                  {column.header}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading &&
              Array.from({ length: 5 }, (_, index) => (
                <TableRow key={`skeleton-${index}`}>
                  {columns.map((column) => (
                    <TableCell key={column.key}>
                      <Skeleton variant="text" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {!loading &&
              rows.map((row) => (
                <TableRow
                  key={getRowId(row)}
                  hover={!!onRowClick}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  sx={onRowClick ? { cursor: 'pointer' } : undefined}
                >
                  {columns.map((column) => (
                    <TableCell key={column.key} align={column.align ?? 'left'}>
                      {column.render ? column.render(row) : row[column.key]}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </TableContainer>
      {showEmpty && (
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      )}
      {meta && meta.pages > 1 && (
        <Stack
          direction="row"
          sx={{
            justifyContent: 'space-between',
            alignItems: 'center',
            px: 2,
            py: 1.5,
            borderTop: 1,
            borderColor: 'divider',
          }}
        >
          <Typography variant="body2" color="text.secondary">
            {meta.total} total
          </Typography>
          <Pagination
            count={meta.pages}
            page={meta.page}
            onChange={(_event, next) => onPageChange?.(next)}
            color="primary"
            shape="rounded"
          />
        </Stack>
      )}
    </Box>
  );
}
