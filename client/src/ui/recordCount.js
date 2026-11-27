// The record count of a list page, for PageHeader `count`: "24 students", "1 request". Nothing while loading, so the
// count never shows a stale number. Uses the server total when the list is paged, otherwise the rows shown.
export default function recordCount({ loading, meta, rows, noun, plural = `${noun}s` }) {
  if (loading) return undefined;
  const total = meta?.total ?? rows?.length;
  if (total === undefined || total === null) return undefined;
  return `${total} ${total === 1 ? noun : plural}`;
}
