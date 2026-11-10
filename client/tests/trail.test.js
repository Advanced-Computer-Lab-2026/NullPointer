import { describe, expect, it } from 'vitest';
import { activeNavPath, backTarget, buildTrail } from '../src/layouts/trail';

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
    expect(labels('/advising-schedules/65f0a1b2c3d4/draft')).toEqual(['Advising schedules', 'Draft']);
    expect(backTarget(buildTrail('/advising-schedules/65f0a1b2c3d4/draft', items)).to).toBe('/advising-schedules');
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
