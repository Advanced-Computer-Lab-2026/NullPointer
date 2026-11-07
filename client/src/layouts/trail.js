// Builds the breadcrumb trail and the Back target from the URL, so every page is reversible without the browser's Back button.
// /advising-schedules/65f0.../draft  ->  Home > Advising schedules > Draft   (Back goes to /advising-schedules)
const labelFor = (segment) => {
  if (/\d/.test(segment)) return 'Details'; // ids and numbers
  const text = decodeURIComponent(segment).replace(/[-_]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function buildTrail(pathname, items) {
  const known = new Map(items.map((item) => [item.path, item.label]));
  const segments = pathname.split('/').filter(Boolean);
  const trail = [];
  let current = '';
  segments.forEach((segment, index) => {
    current += `/${segment}`;
    const isLast = index === segments.length - 1;
    if (known.has(current)) trail.push({ label: known.get(current), to: current });
    else if (isLast) trail.push({ label: labelFor(segment), to: current });
  });
  return [{ label: 'Home', to: '/' }, ...trail];
}

// The page one level up: the previous crumb, or Home.
export function backTarget(trail) {
  return trail.length > 1 ? trail[trail.length - 2] : null;
}
