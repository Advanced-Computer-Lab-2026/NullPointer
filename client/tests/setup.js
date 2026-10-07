import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Keep DOM state isolated between interaction scenarios.
afterEach(() => { cleanup(); });
