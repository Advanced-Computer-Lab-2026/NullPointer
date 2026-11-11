import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppLayout from '../src/layouts/AppLayout';
import navItems from '../src/layouts/navItems';
import { ROLES } from '../src/utils/constants';

// Sidebar highlighting: sibling pages under /offerings must not light up the "Create course offering" link.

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
  it('puts the offering pages in the same section', () => {
    const groups = ['/offerings', '/offerings/view', '/offerings/duplicate'].map(
      (path) => navItems.find((item) => item.path === path)?.group,
    );
    expect(groups).toEqual(['Catalogue', 'Catalogue', 'Catalogue']);
    expect(ROLES.ADMINISTRATOR).toBe('administrator');
  });

  it.each([
    ['/offerings', 'Create course offering'],
    ['/offerings/view', 'View course offerings'],
    ['/offerings/duplicate', 'Duplicate offerings'],
  ])('highlights only one link on %s', (path, label) => {
    expect(activeLinks(path)).toEqual([label]);
  });
});
