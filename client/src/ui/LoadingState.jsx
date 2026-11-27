import { Box, Skeleton, Stack } from '@mui/material';
import PageContainer from './PageContainer';
import { useInPage } from './pageContext';
import { palette } from './themeVars';

// Skeleton placeholders that have the SHAPE of what is loading, so nothing jumps when the data arrives
// (UI revamp: the old placeholders were big grey blocks that looked like no page).
//
// Quick presets (variant):
//   'page'      a page header and two sections (details, then a table)       (default; whole-page loading)
//   'sections'  two sections, for a page whose header is already on screen
//   'list'      rows, inside a section or a dialog
//   'cards'     a grid of cards
// Or describe the page yourself:
//   header   = { meta: 2, subtitle: true, actions: 1, tabs: 4, stepper: true }   (or false for no header)
//   sections = ['details', 'table'] or [{ kind: 'details', columns: 3, rows: 2, title: false }, ...]
// Section kinds: details (label and value pairs), table, form (fields), stats (tiles), timetable, list, text, alert,
// split (a wide column of tall rows beside a narrow column, each with its own title).
// Returned by a page on its own (outside a PageContainer) it puts itself in one, so it keeps the page width and tabs.

const seamSx = (t) => ({
  borderBottom: '1.5px dashed',
  borderColor: palette(t).seam ?? palette(t).divider,
});

const Line = ({ width = '100%', height = 14, sx }) => (
  <Skeleton variant="rounded" width={width} height={height} sx={sx} />
);

function SectionTitle() {
  // Same shape as a SectionCard heading: the 32px icon square, centred on the title and description lines.
  return (
    <Box sx={(t) => ({ pb: 1.25, mb: 2, ...seamSx(t) })}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <Skeleton variant="rounded" width={32} height={32} sx={{ flexShrink: 0, borderRadius: 1.5 }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Line width={180} height={20} />
          <Line width={320} height={12} sx={{ mt: 0.75, maxWidth: '60%' }} />
        </Box>
      </Stack>
    </Box>
  );
}

function Details({ columns = 2, rows = 3 }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${columns}, minmax(0, 1fr))` },
        columnGap: 3,
        rowGap: 2.25,
      }}
    >
      {Array.from({ length: columns * rows }, (_, i) => (
        <Box key={i}>
          <Line width={90} height={11} />
          <Line width={`${55 + ((i * 17) % 35)}%`} height={18} sx={{ mt: 0.75 }} />
        </Box>
      ))}
    </Box>
  );
}

function Table({ rows = 5, columns = 6 }) {
  const cell = (i, j) => `${50 + ((i * 13 + j * 29) % 45)}%`;
  return (
    <Box>
      <Box
        sx={(t) => ({
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, 1fr)`,
          gap: 2,
          px: 2,
          py: 1.5,
          ...seamSx(t),
        })}
      >
        {Array.from({ length: columns }, (_, j) => (
          <Line key={j} width="55%" height={10} />
        ))}
      </Box>
      {Array.from({ length: rows }, (_, i) => (
        <Box
          key={i}
          sx={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, 1fr)`,
            gap: 2,
            px: 2,
            py: 1.75,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          {Array.from({ length: columns }, (_, j) => (
            <Line key={j} width={cell(i, j)} height={14} />
          ))}
        </Box>
      ))}
    </Box>
  );
}

function Form({ fields = 2, columns = 2 }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${columns}, minmax(0, 1fr))` },
        gap: 2,
      }}
    >
      {Array.from({ length: fields }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={40} />
      ))}
    </Box>
  );
}

function Stats({ count = 3 }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${count}, minmax(0, 1fr))` },
        gap: 2,
      }}
    >
      {Array.from({ length: count }, (_, i) => (
        <Stack
          key={i}
          direction="row"
          spacing={1.5}
          sx={(t) => ({
            p: 2,
            borderRadius: 2,
            border: `1.5px dashed ${palette(t).divider}`,
            alignItems: 'flex-start',
          })}
        >
          <Skeleton variant="rounded" width={34} height={34} />
          <Box sx={{ flex: 1 }}>
            <Line width="60%" height={12} />
            <Line width="40%" height={24} sx={{ mt: 0.75 }} />
            <Line width="70%" height={10} sx={{ mt: 0.75 }} />
          </Box>
        </Stack>
      ))}
    </Box>
  );
}

function Timetable() {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(52px, 104px) repeat(5, minmax(0, 1fr))',
        gap: 0.5,
      }}
    >
      <Box />
      {Array.from({ length: 5 }, (_, i) => (
        <Line key={`h${i}`} width="60%" height={12} sx={{ my: 1, mx: 1 }} />
      ))}
      {Array.from({ length: 6 }, (_, d) => [
        <Line key={`d${d}`} width="70%" height={12} sx={{ alignSelf: 'center' }} />,
        // About a third of the cells hold a session (a skeleton block); the rest are empty cells, as in a real week.
        ...Array.from({ length: 5 }, (_, s) =>
          (d * 5 + s) % 3 === 0 ? (
            <Skeleton key={`${d}-${s}`} variant="rounded" height={68} />
          ) : (
            <Box
              key={`${d}-${s}`}
              sx={{ height: 68, borderRadius: 0.75, border: 1, borderColor: 'divider' }}
            />
          ),
        ),
      ])}
    </Box>
  );
}

function List({ rows = 4 }) {
  return (
    <Stack spacing={1}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={44} />
      ))}
    </Stack>
  );
}

function Text({ rows = 3 }) {
  return (
    <Stack spacing={1}>
      {Array.from({ length: rows }, (_, i) => (
        <Line key={i} width={i === rows - 1 ? '45%' : '90%'} height={14} />
      ))}
    </Stack>
  );
}

// A wide column of tall rows beside a narrow column of short ones (for example ranked preferences and the week).
function Split({ rows = 3, side = 6 }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 300px' },
        gap: 3,
      }}
    >
      <Box>
        <SectionTitle />
        <Stack spacing={1.25}>
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} variant="rounded" height={112} />
          ))}
        </Stack>
      </Box>
      <Box>
        <SectionTitle />
        <Stack spacing={0.75}>
          {Array.from({ length: side }, (_, i) => (
            <Skeleton key={i} variant="rounded" height={38} />
          ))}
        </Stack>
      </Box>
    </Box>
  );
}

const KINDS = {
  split: Split,
  details: Details,
  table: Table,
  form: Form,
  stats: Stats,
  timetable: Timetable,
  list: List,
  text: Text,
  alert: () => <Skeleton variant="rounded" height={48} />,
};
// Shapes that usually sit WITHOUT a section title above them.
const UNTITLED = new Set(['stats', 'alert', 'split']);

function Section({ spec }) {
  const { kind = 'details', title, ...props } = typeof spec === 'string' ? { kind: spec } : spec;
  const Body = KINDS[kind] ?? Details;
  const showTitle = title ?? !UNTITLED.has(kind);
  return (
    <Box>
      {showTitle && <SectionTitle />}
      <Body {...props} />
    </Box>
  );
}

function Header({ meta = 0, subtitle = true, actions = 0, tabs = 0, stepper = false }) {
  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}
      >
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
          >
            <Line width={300} height={36} sx={{ maxWidth: '70%' }} />
            {Array.from({ length: meta }, (_, i) => (
              <Line key={i} width={i === 0 ? 120 : 96} height={22} />
            ))}
          </Stack>
          {subtitle && <Line width={460} height={16} sx={{ mt: 1.5, maxWidth: '60%' }} />}
        </Box>
        {actions > 0 && (
          <Stack direction="row" spacing={1}>
            {Array.from({ length: actions }, (_, i) => (
              <Skeleton key={i} variant="rounded" width={i === 0 ? 130 : 118} height={36} />
            ))}
          </Stack>
        )}
      </Stack>
      {tabs > 0 && (
        <Stack direction="row" spacing={3} sx={(t) => ({ pb: 1.5, ...seamSx(t) })}>
          {Array.from({ length: tabs }, (_, i) => (
            <Line key={i} width={i === 0 ? 70 : 96} height={16} />
          ))}
        </Stack>
      )}
      {stepper && (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          {[0, 1, 2].map((i) => [
            <Skeleton key={`c${i}`} variant="circular" width={26} height={26} />,
            <Line key={`l${i}`} width={90} height={14} />,
            i < 2 && <Box key={`b${i}`} sx={{ flex: 1, height: 2, bgcolor: 'divider' }} />,
          ])}
        </Stack>
      )}
    </>
  );
}

const PRESETS = {
  page: { header: {}, sections: ['details', 'table'] },
  sections: { header: false, sections: ['details', 'table'] },
};

export default function LoadingState({ variant = 'page', rows = 5, header, sections }) {
  const inPage = useInPage();
  if (variant === 'cards') {
    return (
      <Box
        role="status"
        aria-label="Loading"
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
        }}
      >
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={120} />
        ))}
      </Box>
    );
  }
  if (variant === 'list') {
    return (
      <Box role="status" aria-label="Loading">
        <List rows={rows} />
      </Box>
    );
  }
  const preset = PRESETS[variant] ?? PRESETS.page;
  const head = header === undefined ? preset.header : header;
  const parts = sections ?? preset.sections;
  const content = (
    <Stack spacing={3.5} role="status" aria-label="Loading">
      {head && <Header {...head} />}
      {parts.map((spec, i) => (
        <Section key={i} spec={spec} />
      ))}
    </Stack>
  );
  // Only a whole page (with its header) wraps itself; sections are already inside one.
  return inPage || !head ? content : <PageContainer>{content}</PageContainer>;
}
