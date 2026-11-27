// Breadcrumbs and the Back target, built from the URL and the sidebar links.
// Rule: a page that is itself a sidebar link (or Home) gets no breadcrumb: the sidebar already shows where you are.
// Any other page shows "<nearest sidebar ancestor> › <this page>" and Back goes to that ancestor (or Home).
//   /advising-schedules                  -> no breadcrumb (sidebar link)
//   /advising-schedules/65f0.../draft    -> Advising schedules › Draft          (Back: /advising-schedules)
//   /students/65f0...                    -> Students › Details                  (Back: /students)
//   /schedule-templates/65f0.../edit     -> Schedule Templates › Edit
const isId = (segment) => /\d/.test(segment);

const labelFor = (segment) => {
  if (isId(segment)) return 'Details'; // ids and numbers
  const text = decodeURIComponent(segment).replace(/[-_]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const clean = (pathname) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);

// The sidebar link the page belongs to: the link itself, or the longest link path that is a parent of the URL.
export function activeNavPath(pathname, items) {
  const path = clean(pathname);
  let best = null;
  for (const item of items) {
    if (item.path === '/') continue;
    if (path === item.path || path.startsWith(`${item.path}/`)) {
      if (!best || item.path.length > best.path.length) best = item;
    }
  }
  return best?.path ?? (path === '/' ? '/' : null);
}

// `from` (optional, [{ label, to }]) is the trail of the page the user came from, passed in the navigation state: a page
// that is opened from another page (and has no sidebar parent) shows "<from trail> › <this page>", and Back goes to the
// last page of `from`.
// `currentLabel` (optional) names the current page in that trail instead of the last URL segment.
export function buildTrail(pathname, items, from, currentLabel) {
  const path = clean(pathname);
  if (path === '/' || items.some((item) => item.path === path)) return [];

  if (Array.isArray(from) && from.length > 0 && !activeNavPath(path, items)) {
    const last = path.split('/').filter(Boolean).pop() ?? '';
    const label = currentLabel ?? (isId(last) ? 'Details' : labelFor(last));
    return [...from, { label, to: path }];
  }

  const ancestorPath = activeNavPath(path, items);
  const ancestor = ancestorPath ? items.find((item) => item.path === ancestorPath) : null;
  const parent = ancestor
    ? { label: ancestor.label, to: ancestor.path }
    : { label: 'Home', to: '/' };

  // The current page is named by its last URL segment; an id at the end becomes "Details" (".../65f0.../draft" -> "Draft").
  // A page with no sidebar parent (opened by its address, without a trail) uses the label it is given, and a ".../new"
  // page is named after the segment before it: /graduation-plans/new -> "Home › Graduation plan", not "Home › New".
  const segments = path.split('/').filter(Boolean);
  const last = segments.at(-1) ?? '';
  let label = isId(last) ? 'Details' : labelFor(last);
  if (!ancestor && currentLabel) label = currentLabel;
  else if (!ancestor && last === 'new' && segments.length > 1) {
    label = labelFor(segments.at(-2)).replace(/s$/, '');
  }
  return [parent, { label, to: path }];
}

// The page one level up: the nearest sidebar ancestor, or Home. null when there is no breadcrumb.
export function backTarget(trail) {
  return trail.length > 1 ? trail[trail.length - 2] : null;
}

// The last query string seen on each page (?q=ali&status=paid&page=2), so Back and the breadcrumb links return to a list
// with the search, filters and page the user left it with (useUrlListState keeps them in the URL). In memory only: a
// reload or a new tab starts clean, and a crumb that already has a query string is left as it is.
const lastSearchByPath = new Map();

// Called by the layout on every navigation. An empty query string forgets the page's filters.
export function rememberSearch(pathname, search) {
  const path = clean(pathname);
  if (search && search !== '?') lastSearchByPath.set(path, search.startsWith('?') ? search : `?${search}`);
  else lastSearchByPath.delete(path);
}

// "/financial-records" -> "/financial-records?q=64-1&status=paid" when that was the last query string on that page.
export function withRememberedSearch(to) {
  if (!to || to.includes('?')) return to;
  return `${to}${lastSearchByPath.get(clean(to)) ?? ''}`;
}

// For tests only.
export function forgetSearches() {
  lastSearchByPath.clear();
}
