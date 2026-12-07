import { Stack, Typography } from '@mui/material';

// Shows the assistant's answer as formatted text without a Markdown library: paragraphs, "-" and "1." lists,
// "#" headings and **bold**. Anything else is plain text, and stray "**" markers are dropped.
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

function toBlocks(text) {
  const blocks = [];
  let list = null;
  const flush = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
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

export default function AnswerText({ text }) {
  return (
    <Stack spacing={1}>
      {toBlocks(text).map((block, index) => {
        if (block.type === 'list') {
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
