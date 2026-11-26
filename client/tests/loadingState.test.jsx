import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LoadingState, PageContainer } from '../src/ui';

// UI revamp: skeletons take the shape of what is loading (header parts and section kinds).
describe('LoadingState', () => {
  it('renders every section kind with a page header', () => {
    render(
      <LoadingState
        header={{ meta: 2, actions: 2, tabs: 3, stepper: true }}
        sections={[
          'details',
          'table',
          'form',
          'stats',
          'timetable',
          'list',
          'text',
          'alert',
          'split',
        ]}
      />,
    );
    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(1);
  });

  it('keeps the presets working', () => {
    const { container } = render(
      <PageContainer>
        <LoadingState variant="sections" />
        <LoadingState variant="list" rows={2} />
        <LoadingState variant="cards" rows={2} />
      </PageContainer>,
    );
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(3);
  });

  it('does not wrap section-only skeletons in a second page frame', () => {
    const { container } = render(<LoadingState header={false} sections={['details']} />);
    expect(container.firstChild.getAttribute('role')).toBe('status');
  });
});
