import { describe, expect, it } from 'vitest';
import {
  activeNavPath,
  backTarget,
  buildTrail,
  forgetSearches,
  rememberSearch,
  withRememberedSearch,
} from '../src/layouts/trail';

const items = [
  { path: '/advising-schedules', label: 'Advising schedules' },
  { path: '/students', label: 'Students' },
  { path: '/schedule-templates', label: 'Schedule Templates' },
  { path: '/offerings', label: 'Create course offering' },
  { path: '/offerings/view', label: 'View course offerings' },
  { path: '/academic-history', label: 'Academic History' },
];
const labels = (path) => buildTrail(path, items).map((crumb) => crumb.label);

describe('breadcrumb rule (Wovn re-skin)', () => {
  it('shows no breadcrumb on Home or on a page that is itself a sidebar link', () => {
    expect(buildTrail('/', items)).toEqual([]);
    expect(buildTrail('/advising-schedules', items)).toEqual([]);
    expect(buildTrail('/offerings/view', items)).toEqual([]);
    expect(buildTrail('/students/', items)).toEqual([]);
    expect(backTarget(buildTrail('/students', items))).toBeNull();
  });

  it('names the nearest sidebar ancestor as the parent and Back goes there', () => {
    expect(labels('/advising-schedules/65f0a1b2c3d4/draft')).toEqual([
      'Advising schedules',
      'Draft',
    ]);
    expect(backTarget(buildTrail('/advising-schedules/65f0a1b2c3d4/draft', items)).to).toBe(
      '/advising-schedules',
    );
    expect(labels('/students/65f0a1b2c3d4')).toEqual(['Students', 'Details']);
    expect(labels('/schedule-templates/new')).toEqual(['Schedule Templates', 'New']);
    expect(labels('/schedule-templates/65f0a1/edit')).toEqual(['Schedule Templates', 'Edit']);
  });

  it('falls back to Home when no sidebar link is an ancestor', () => {
    expect(labels('/somewhere/else')).toEqual(['Home', 'Else']);
    expect(backTarget(buildTrail('/somewhere/else', items)).to).toBe('/');
  });

  it('marks exactly one sidebar link as active, the longest matching one', () => {
    expect(activeNavPath('/offerings/view', items)).toBe('/offerings/view');
    expect(activeNavPath('/offerings', items)).toBe('/offerings');
    expect(activeNavPath('/advising-schedules/1/draft', items)).toBe('/advising-schedules');
    expect(activeNavPath('/', items)).toBe('/');
    expect(activeNavPath('/nowhere', items)).toBeNull();
  });
});

// A page opened from another page (and with no sidebar parent) brings the trail of that page in the navigation state:
// the graduation plan page opened from an Advising Student's page (REQ-053, REQ-103).
describe('breadcrumb with the trail of the page the user came from', () => {
  const from = [
    { label: 'Advising Students', to: '/advising-students' },
    { label: 'Details', to: '/advising-students/s1' },
  ];

  it('shows that trail, then the current page, and Back goes to the last page of the trail', () => {
    const trail = buildTrail('/graduation-plans/new', items, from, 'Graduation plan');
    expect(trail).toEqual([...from, { label: 'Graduation plan', to: '/graduation-plans/new' }]);
    expect(backTarget(trail)).toEqual({ label: 'Details', to: '/advising-students/s1' });
  });

  it('names the current page after the last segment of the URL when no label is given', () => {
    expect(buildTrail('/graduation-plans/new', items, from).at(-1).label).toBe('New');
  });

  it('names the current page "Details" when the URL ends with an id and no label is given', () => {
    expect(buildTrail('/graduation-plans/65f0a1b2', items, from).at(-1).label).toBe('Details');
  });

  it('prefers the label it is given, even for an id at the end of the URL', () => {
    expect(buildTrail('/graduation-plans/65f0a1b2', items, from, 'Plan').at(-1).label).toBe('Plan');
  });

  it('is ignored when the page has a sidebar parent: the normal trail is shown', () => {
    expect(
      buildTrail('/students/65f0a1b2c3d4', items, from, 'Graduation plan').map((c) => c.label),
    ).toEqual(['Students', 'Details']);
  });

  it('shows no breadcrumb on a page that is itself a sidebar link, whatever the trail', () => {
    expect(buildTrail('/students', items, from, 'Graduation plan')).toEqual([]);
    expect(buildTrail('/', items, from)).toEqual([]);
  });

  it.each([
    ['an empty trail', []],
    ['no trail', undefined],
    ['a trail that is not a list', 'Advising Students'],
  ])('falls back to Home for %s, keeping the label it is given', (_name, brokenTrail) => {
    expect(
      buildTrail('/graduation-plans/new', items, brokenTrail, 'Graduation plan').map(
        (c) => c.label,
      ),
    ).toEqual(['Home', 'Graduation plan']);
  });

  it('names a ".../new" page with no sidebar parent after the segment before it', () => {
    expect(buildTrail('/graduation-plans/new', items).map((c) => c.label)).toEqual([
      'Home',
      'Graduation plan',
    ]);
  });
});

describe('Back and the breadcrumb keep the search and filters of the page they return to', () => {
  it('adds the last query string seen on that page', () => {
    forgetSearches();
    rememberSearch('/financial-records', '?q=64-1&status=paid&page=2');
    rememberSearch('/financial-records/65f1c2d3e4f5a6b7c8d9e0f1', '');
    expect(withRememberedSearch('/financial-records')).toBe('/financial-records?q=64-1&status=paid&page=2');
    expect(withRememberedSearch('/financial-records/')).toBe('/financial-records/?q=64-1&status=paid&page=2');
  });

  it('forgets the filters once the page is shown without a query string', () => {
    forgetSearches();
    rememberSearch('/financial-records', '?status=paid');
    rememberSearch('/financial-records', '');
    expect(withRememberedSearch('/financial-records')).toBe('/financial-records');
  });

  it('leaves a page never visited, an empty target and a target with its own query string as they are', () => {
    forgetSearches();
    rememberSearch('/students', '?q=ali');
    expect(withRememberedSearch('/advising-schedules')).toBe('/advising-schedules');
    expect(withRememberedSearch('/students?q=omar')).toBe('/students?q=omar');
    expect(withRememberedSearch(null)).toBe(null);
  });
});
