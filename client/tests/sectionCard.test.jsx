import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { PageContainer, SectionCard } from '../src/ui';

// Section headings: an icon that says what the section shows, or a number on pages of ordered steps.
describe('SectionCard heading marker', () => {
  it('shows the icon beside the title and no number', () => {
    const { container } = render(
      <SectionCard icon={ReceiptLongOutlinedIcon} title="Transaction history" description="Newest first.">
        rows
      </SectionCard>,
    );
    expect(screen.getByRole('heading', { name: 'Transaction history' })).toBeTruthy();
    expect(container.querySelector('[data-testid="ReceiptLongOutlinedIcon"]')).toBeTruthy();
  });

  it('numbers only the step sections of a page', () => {
    const { container } = render(
      <PageContainer>
        <SectionCard step title="Term identity">a</SectionCard>
        <SectionCard step title="Term and teaching dates">b</SectionCard>
        <SectionCard icon={ReceiptLongOutlinedIcon} title="Existing terms">c</SectionCard>
      </PageContainer>,
    );
    // the number is drawn by a CSS counter on an empty marker span; the icon section has an icon instead
    const sections = [...container.querySelectorAll('section')];
    expect(sections.map((s) => Boolean(s.querySelector('svg')))).toEqual([false, false, true]);
    expect(sections.map((s) => s.querySelector('span[aria-hidden="true"]') !== null)).toEqual([true, true, false]);
  });

  it('shows no marker without a title', () => {
    const { container } = render(<SectionCard icon={ReceiptLongOutlinedIcon}>only content</SectionCard>);
    expect(container.querySelector('svg')).toBeNull();
  });
});
