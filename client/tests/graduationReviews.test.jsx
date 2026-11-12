import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import GraduationReviewsPage from '../src/pages/graduationReviews/GraduationReviewsPage';
import { getGraduationReviews } from '../src/api/graduationReviews';

vi.mock('../src/api/graduationReviews', () => ({ getGraduationReviews: vi.fn() }));

describe('Graduation Reviews Page', () => {
  it('loads and displays graduation plans', async () => {
    getGraduationReviews.mockResolvedValue({ items: [{ _id: '1', status: 'submitted' }], meta: {} });
    render(<MemoryRouter><GraduationReviewsPage /></MemoryRouter>);
    expect(await screen.findByText('Graduation Plan Reviews')).toBeTruthy();
  });
});