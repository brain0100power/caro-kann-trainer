import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/caro-kann-trainer/',
  plugins: [react()],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
