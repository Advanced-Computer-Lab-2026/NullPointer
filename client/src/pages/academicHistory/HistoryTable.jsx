import { DataTable } from '../../ui';

// The academic history tables (completed, current, remaining, transcript terms, mandatory candidates), drawn by the
// kit's DataTable. columns: [{ label, render(row), align? }]; emptyText is the title of the empty state.
export default function HistoryTable({ columns, rows, rowKey, emptyText }) {
  const tableColumns = columns.map((column) => ({
    key: column.label,
    header: column.label,
    align: column.align,
    render: column.render,
  }));
  return (
    <DataTable
      dense
      columns={tableColumns}
      rows={rows}
      getRowId={rowKey}
      emptyTitle={emptyText}
      emptyDescription=""
    />
  );
}
