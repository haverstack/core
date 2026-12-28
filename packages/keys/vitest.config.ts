import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@haverstack/core/did': resolve(__dirname, '../core/src/did/index.ts'),
      '@haverstack/core/wire': resolve(__dirname, '../core/src/wire/index.ts'),
      '@haverstack/core/seal': resolve(__dirname, '../core/src/seal.ts'),
      '@haverstack/core/testing': resolve(__dirname, '../core/src/testing.ts'),
      '@haverstack/core': resolve(__dirname, '../core/src/index.ts'),
      '@haverstack/ucan': resolve(__dirname, '../ucan/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
  },
});
