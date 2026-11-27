import { Box } from '@mui/material';
import { SectionGridContext } from './sectionGridContext';

// Two SectionCards side by side (UI revamp, PM feedback week): a wide main column and a narrow side column on large
// screens, stacked below. Every SectionCard inside gets the same header height, so their dashed seams sit on one line
// even when one has a description and the other an action button.
//   <SectionGrid><SectionCard title="Waiting on you" .../><SectionCard title="Deadlines" .../></SectionGrid>
// ratio: 'wide' (default, 1.6 : 1) or 'even' (1 : 1).
export default function SectionGrid({ children, ratio = 'wide', headerMinHeight = 64 }) {
  const columns = ratio === 'even' ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1.6fr) minmax(0, 1fr)';
  return (
    <SectionGridContext.Provider value={{ headerMinHeight }}>
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: columns }, alignItems: 'start' }}>
        {children}
      </Box>
    </SectionGridContext.Provider>
  );
}
