import { createContext, useContext } from 'react';

// The tab strip of the current page's tab group, provided by the layout: { tabs: [{ label, path, to }], value } or
// null. PageContainer reads it and draws PageTabs above the page header, at the page's own width.
export const PageTabsContext = createContext(null);
export const usePageTabs = () => useContext(PageTabsContext);
