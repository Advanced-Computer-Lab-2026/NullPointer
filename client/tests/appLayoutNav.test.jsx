import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppLayout from '../src/layouts/AppLayout';
import navItems from '../src/layouts/navItems';
import { buildTrail } from '../src/layouts/trail';
import { ROLES } from '../src/utils/constants';

// Sidebar highlighting (UI revamp): the three offering pages are tabs of one "Course offerings" link.

vi.mock('../src/hooks/useAuth', () => ({
  default: () => ({ user: { role: 'administrator', fullName: 'Admin' }, logout: vi.fn() }),
}));
vi.mock('../src/components/NotificationBell', () => ({ default: () => null }));
vi.mock('../src/layouts/UserMenu', () => ({ default: () => null }));
vi.mock('../src/layouts/CommandPalette', () => ({ default: () => null }));

const activeLinks = (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppLayout />
    </MemoryRouter>,
  );
  return screen
    .getAllByRole('link')
    .filter((link) => link.classList.contains('active'))
    .map((link) => link.textContent);
};

describe('AppLayout sidebar', () => {
  it('has no "New graduation plan" item for an advisor, and the page still has a trail', () => {
    const forAdvisor = navItems.filter((item) => !item.roles || item.roles.includes(ROLES.ADVISOR));
    expect(forAdvisor.some((item) => item.label === 'New graduation plan')).toBe(false);
    expect(forAdvisor.some((item) => item.path === '/graduation-plans/new')).toBe(false);
    expect(buildTrail('/graduation-plans/new', forAdvisor)).toEqual([
      { label: 'Home', to: '/' },
      { label: 'Graduation plan', to: '/graduation-plans/new' },
    ]);
  });

  it('puts the offering pages in the same section', () => {
    const groups = ['/offerings', '/offerings/view', '/offerings/duplicate'].map(
      (path) => navItems.find((item) => item.path === path)?.group,
    );
    expect(groups).toEqual(['Catalogue', 'Catalogue', 'Catalogue']);
    expect(ROLES.ADMINISTRATOR).toBe('administrator');
  });

  it.each([['/offerings'], ['/offerings/view'], ['/offerings/duplicate']])(
    'highlights only the Course offerings link on %s',
    (path) => {
      expect(activeLinks(path)).toEqual(['Course offerings']);
    },
  );

  it('shows the three offering pages as tabs, opening on Offerings', () => {
    render(
      <MemoryRouter initialEntries={['/offerings/duplicate']}>
        <AppLayout />
      </MemoryRouter>,
    );
    const sidebarLink = screen.getAllByRole('link').find((link) => link.textContent === 'Course offerings');
    expect(sidebarLink.getAttribute('href')).toBe('/offerings/view');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });
});
