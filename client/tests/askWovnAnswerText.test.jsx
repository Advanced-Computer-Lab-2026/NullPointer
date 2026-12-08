import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import AnswerText from '../src/pages/askWovn/AnswerText';

describe('Ask Wovn answer text', () => {
  it('shows bold text and lists without any Markdown markers', () => {
    const { container } = render(
      <AnswerText
        text={
          '**Two students** are blocked.\n\n- Ahmed Hassan\n- Farida Samir\n\n1. First\n2. Second'
        }
      />,
    );
    expect(container.querySelector('strong').textContent).toBe('Two students');
    expect(screen.getAllByRole('listitem').length).toBe(4);
    expect(container.querySelectorAll('ul').length).toBe(1);
    expect(container.querySelectorAll('ol').length).toBe(1);
    expect(container.textContent.includes('*')).toBe(false);
  });

  it('drops an unbalanced bold marker and keeps the text', () => {
    const { container } = render(<AnswerText text="There are **0 students" />);
    expect(container.textContent).toBe('There are 0 students');
  });

  it('shows a Markdown financial table as compact records without technical references', () => {
    const { container } = render(
      <AnswerText
        text={
          'Here are the records.\n\n' +
          '\\| Created (UTC) | Student (ID) | Request | Hours | Amount | Method | Status | Reference |\n' +
          '\\|---|---|---|---|---|---|---|---|\n' +
          '\\| 2026-12-04 10:58 | Mostafa Adel (61-12094) | B458CAE4 | 5 | 4000 | Gateway | Failed | pi_3EvalSeedmostafaDeclined0001 |\n' +
          '\\| 2026-11-27 10:59 | Layla Magdy (55-09841) | B458CAF4 | 8 | 6400 | Wallet | Refunded | WAL-D5176E71240D |'
        }
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Mostafa Adel (61-12094)')).toBeTruthy();
    expect(screen.getByText('EGP 4,000.00')).toBeTruthy();
    expect(screen.getByText('Card (online)')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getAllByText('Created (Cairo)')).toHaveLength(2);
    expect(container.textContent).not.toContain('pi_');
    expect(container.textContent).not.toContain('WAL-');
    expect(container.textContent).not.toContain('B458CAE4');
    expect(container.textContent).not.toContain('|---|');
  });

  it('renders financial tables with repeated escaped pipes as record cards', () => {
    const { container } = render(
      <AnswerText
        text={
          'Here are the records.\n\n' +
          '\\\\| Created (UTC) | Student (ID) | Request | Hours | Amount | Option | Method | Status | Reference |\n' +
          '\\\\|---|---|---|---|---|---|---|---|---|\n' +
          '\\\\| 2026-12-04 10:58 | Student One (61-12094) | B458CAE4 | 5 | 4000 | Pay now | Gateway | Failed | pi_3EvalSeed0001 |\n' +
          '\\\\| 2026-12-02 10:58 | Student Two (61-13310) | B458CAEA | 4 | 3200 | Next installment | — | Deferred | DEF-97B53845C28F |'
        }
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Student One (61-12094)')).toBeTruthy();
    expect(screen.getByText('EGP 4,000.00')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(container.textContent).not.toContain('|---|');
    expect(container.textContent).not.toContain('pi_');
  });

  it('hides payment references in older saved prose answers', () => {
    const { container } = render(
      <AnswerText text="The payment pi_3EvalSeedkareemDeclined0001 failed; request B458CAE4 and DEF-97B53845C28F are deferred." />,
    );
    expect(container.textContent).toContain('card payment');
    expect(container.textContent).toContain('deferred charge');
    expect(container.textContent).toContain('extra-hours request');
    expect(container.textContent).not.toContain('pi_');
    expect(container.textContent).not.toContain('DEF-');
    expect(container.textContent).not.toContain('B458CAE4');
  });

  it('renders labeled record details with the site status component', () => {
    render(
      <AnswerText
        text={'**Request**\n- **Course:** CSEN 704\n- **Status:** Approved\n- **Amount:** 4000'}
      />,
    );
    expect(screen.getByText('Course')).toBeTruthy();
    expect(screen.getByText('CSEN 704')).toBeTruthy();
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.getByText('EGP 4,000.00')).toBeTruthy();
  });
});
