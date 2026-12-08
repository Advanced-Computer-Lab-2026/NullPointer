import { Stack, Typography } from '@mui/material';
import { DetailsList, StatusChip } from '../../ui';
import { formatMoney } from '../myExtraHours/format';

// Keep technical payment and database references out of new answers and saved chat history.
function cleanText(text) {
  return String(text ?? '')
    .replace(/\\+\|/g, '|')
    .replace(/\b(?:payment\s+)?(?:pi|ch|pm)_[A-Za-z0-9_]+\b/gi, 'card payment')
    .replace(/\b(?:deferred\s+)?DEF-[A-Za-z0-9]+\b/gi, 'deferred charge')
    .replace(/\bWAL-[A-Za-z0-9]+\b/gi, 'wallet transaction')
    .replace(
      /\b(?:request\s+)?(?=[A-F0-9]{8}\b)(?=[A-F0-9]*[A-F])[A-F0-9]{8}\b/gi,
      'extra-hours request',
    )
    .replace(/\b(?:record\s+)?[a-f0-9]{24}\b/gi, 'record');
}

// Render the assistant's inline Markdown as React text, without injecting HTML.
function inline(text) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part.replace(/\*\*/g, '')
      ),
    );
}

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const isDivider = (line) => {
  const parts = cells(line);
  return parts.length > 1 && parts.every((part) => /^:?-{3,}:?$/.test(part));
};

const isInternalColumn = (header) =>
  /^(?:reference(?: type)?|transaction(?: id| reference)?|payment (?:id|reference|intent)|request(?: id| code)?|record id)$/i.test(
    header,
  );

function toBlocks(text) {
  const blocks = [];
  const lines = cleanText(text).split('\n');
  let list = null;
  const flush = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.includes('|') && index + 1 < lines.length && isDivider(lines[index + 1])) {
      flush();
      const headers = cells(line);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes('|')) {
        const row = cells(lines[index]);
        if (row.length === headers.length) rows.push(row);
        index += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      index -= 1;
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flush();
        list = { type: 'list', ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)[1]);
    } else {
      flush();
      blocks.push(heading ? { type: 'heading', text: heading[1] } : { type: 'p', text: line });
    }
  }
  flush();
  return blocks;
}

function field(header, value) {
  const plain = value.replace(/\*\*/g, '').trim();
  if (/^status$/i.test(header)) return { label: header, value: <StatusChip status={plain} /> };
  if (/^amount$/i.test(header) && /^\d+(?:\.\d+)?$/.test(plain)) {
    return { label: header, value: formatMoney(plain) };
  }
  if (/\(UTC\)$/i.test(header)) {
    const date = new Date(`${plain.replace(' ', 'T')}Z`);
    if (!Number.isNaN(date.getTime())) {
      return {
        label: header.replace(/\(UTC\)$/i, '(Cairo)'),
        value: new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Cairo',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(date),
      };
    }
  }
  if (/^method$/i.test(header) && /^gateway$/i.test(plain)) {
    return { label: header, value: 'Card (online)' };
  }
  return { label: header, value: inline(value) };
}

function TableCards({ headers, rows }) {
  const visible = headers
    .map((header, index) => ({ header, index }))
    .filter(({ header }) => !isInternalColumn(header));
  const title = visible.find(({ header }) => /student|name|course/i.test(header)) ?? visible[0];
  if (!title || rows.length === 0) return <Typography>No records to show.</Typography>;
  return (
    <Stack role="list" spacing={1} aria-label="Answer records">
      {rows.map((row, index) => (
        <Stack
          key={index}
          role="listitem"
          spacing={1}
          sx={{
            p: 1.5,
            border: 1,
            borderColor: 'divider',
            borderRadius: 2,
            bgcolor: 'background.paper',
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            {inline(row[title.index])}
          </Typography>
          <DetailsList
            columns={1}
            items={visible
              .filter(({ index: columnIndex }) => columnIndex !== title.index)
              .map(({ header, index: columnIndex }) => field(header, row[columnIndex]))}
          />
        </Stack>
      ))}
    </Stack>
  );
}

export default function AnswerText({ text }) {
  return (
    <Stack spacing={1.25} sx={{ minWidth: 0, width: '100%' }}>
      {toBlocks(text).map((block, index) => {
        if (block.type === 'table') {
          return <TableCards key={index} headers={block.headers} rows={block.rows} />;
        }
        if (block.type === 'list') {
          const details =
            !block.ordered && block.items.map((item) => item.match(/^\*\*([^*]+):\*\*\s+(.+)$/));
          if (details && details.every(Boolean)) {
            return (
              <DetailsList
                key={index}
                columns={1}
                items={details.map((match) => field(match[1], match[2]))}
              />
            );
          }
          return (
            <Typography key={index} component={block.ordered ? 'ol' : 'ul'} sx={{ m: 0, pl: 3 }}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inline(item)}</li>
              ))}
            </Typography>
          );
        }
        if (block.type === 'heading') {
          return (
            <Typography key={index} sx={{ fontWeight: 700 }}>
              {inline(block.text)}
            </Typography>
          );
        }
        return <Typography key={index}>{inline(block.text)}</Typography>;
      })}
    </Stack>
  );
}
