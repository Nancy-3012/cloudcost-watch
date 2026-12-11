import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // The first run of mongodb-memory-server downloads a MongoDB binary.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
