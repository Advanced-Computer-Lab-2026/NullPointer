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
import { useLayoutEffect, useState } from 'react';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';

// The only table pages use. It handles loading (skeleton rows), error (with retry), empty and server pagination.
//   columns = [{ key: 'name', header: 'Name', render: (row) => row.name, align: 'left', width: 200 }]
//   <DataTable columns={columns} rows={items} getRowId={(r) => r._id} loading={loading} error={error} onRetry={reload}
//              meta={{ page, pages, total }} onPageChange={setPage} onRowClick={(row) => navigate(...)}
//              emptyTitle="No students" emptyDescription="..." emptyAction={<Button>...</Button>} />
// `fill` (list pages): the table grows to the bottom of the window and scrolls inside (header row stays put), so the
// page itself does not scroll. Everything below the table (pagination, the page's bottom space) stays visible.
// `flow` (long lists): the opposite. The table is as tall as its rows and the page scrolls normally, so every row can
// use the whole screen; the header row stays pinned just under the top bar while you scroll.
const APP_BAR_HEIGHT = 64; // the layout's sticky top bar (a 60 px bar on phones, where the header does not pin)
const FILL_MIN = 280; // never shorter than this; on short windows the page scrolls instead

// Keeps the table's max height at "what is left of the window below its top edge", measured against the page at rest
// (scroll position included). It re-measures whenever the page's <main> changes size (a filter panel opening or
// closing, rows loading, pagination appearing) and when the window is resized.
// <main> is observed rather than <body>: the layout gives <body> a minimum height of the window, so when the content
// got SHORTER (the Filters panel closing) <body> kept its size, nothing re-measured and the table stayed short.
function useFillHeight(enabled) {
  const [node, setNode] = useState(null); // a callback ref, so the measuring restarts if the table remounts
  const [maxHeight, setMaxHeight] = useState(null);
  useLayoutEffect(() => {
    if (!enabled || !node || typeof window === 'undefined' || typeof ResizeObserver === 'undefined')
      return undefined;
    const page = node.closest('main') ?? document.body;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = node.getBoundingClientRect();
        const top = rect.top + window.scrollY;
        // What sits below the table inside the page (pagination, the page's bottom space). <main> is as tall as its
        // content, unlike the window, so this does not depend on the table's own height.
        const below = Math.max(0, page.getBoundingClientRect().bottom - rect.bottom);
        const next = Math.max(FILL_MIN, Math.floor(window.innerHeight - top - below));
        setMaxHeight((current) => (current === next ? current : next));
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [enabled, node]);
  return [setNode, maxHeight];
}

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
  fill = false,
  flow = false,
}) {
  const [fillRef, fillHeight] = useFillHeight(fill && !flow);
  if (error)
    return <ErrorState message={typeof error === 'string' ? error : undefined} onRetry={onRetry} />;

  const showEmpty = !loading && rows.length === 0;
  return (
    <Box>
      <TableContainer
        ref={fillRef}
        sx={{
          maxHeight: fill && fillHeight ? fillHeight : { md: '65vh' },
          // `flow`: no inner scrolling at all. `clip` (not `hidden`) keeps this from becoming a scroll container,
          // which is what lets the header pin to the window instead of to the table.
          ...(flow && {
            maxHeight: 'none',
            overflowX: { xs: 'auto', lg: 'clip' },
            overflowY: 'visible',
            '& .MuiTableCell-stickyHeader': {
              top: { lg: APP_BAR_HEIGHT },
              // The usual divider colour, a little thicker (2 px). An inset shadow rather than a border: a border
              // does not travel with a pinned header cell in a collapsed-border table, a shadow does.
              borderBottom: 'none',
              boxShadow: (t) => `inset 0 -2px 0 ${(t.vars ?? t).palette.divider}`,
            },
          }),
        }}
      >
        <Table
          stickyHeader
          size={dense ? 'small' : 'medium'}
          aria-busy={loading}
          // Dense tables use tighter side padding (10 px instead of 16 px) so wide lists fit without scrolling.
          sx={
            dense
              ? {
                  '& .MuiTableCell-root': { px: 1.25 },
                  '& .MuiTableCell-root:first-of-type': { pl: 2 },
                  '& .MuiTableCell-root:last-of-type': { pr: 2 },
                }
              : undefined
          }
        >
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
            {/* Skeleton rows as tall as real ones (the first cell has two lines, like the name over email cells); a
                table that fills the window shows enough of them to reach its bottom. */}
            {loading &&
              Array.from({ length: fill || flow ? 10 : 5 }, (_, index) => (
                <TableRow key={`skeleton-${index}`}>
                  {columns.map((column, columnIndex) => (
                    <TableCell key={column.key}>
                      <Skeleton
                        variant="rounded"
                        height={14}
                        width={`${55 + ((index * 7 + columnIndex * 23) % 40)}%`}
                      />
                      {columnIndex === 0 && (
                        <Skeleton variant="rounded" height={10} width="45%" sx={{ mt: 0.75 }} />
                      )}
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
          {/* The record count sits beside the page title (PageHeader count), so this says where you are instead. */}
          <Typography variant="body2" color="text.secondary">
            Page {meta.page} of {meta.pages}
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