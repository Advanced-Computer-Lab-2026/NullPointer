import { createContext, useContext } from 'react';

// True inside a PageContainer. A page-level LoadingState or ErrorState that a page returns on its own (outside any
// PageContainer) wraps itself in one, so it keeps the page width and the tab strip (UI revamp).
export const PageContext = createContext(false);
export const useInPage = () => useContext(PageContext);
