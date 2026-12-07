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
});
