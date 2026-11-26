import { createContext, useContext } from 'react';

// Set by SectionGrid: the minimum header height its SectionCards use, so side-by-side seams line up.
export const SectionGridContext = createContext(null);
export const useSectionGrid = () => useContext(SectionGridContext);
