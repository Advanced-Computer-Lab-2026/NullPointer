import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: ['./tests/setup.js'],
    // The form tests type field by field; under the full parallel run they can pass 5 s (the default) and fail at random.
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: ['src/utils/offerings.js', 'src/api/offerings.js', 'src/pages/OfferingsPage.jsx'],
    },
  },
});
