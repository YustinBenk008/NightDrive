/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    target: 'es2023',
    rollupOptions: {
      output: {
        // Keep the heavy Babylon engine out of the application entry chunk so
        // the game UI/shell (index) loads independently of the renderer. Both
        // are still loaded eagerly — this is a chunk-boundary split, not a
        // lazy-load — but it shrinks the app chunk and clarifies ownership.
        manualChunks(id) {
          if (id.includes('node_modules/@babylonjs')) {
            return 'babylon';
          }
          if (id.includes('node_modules/@dimforge')) {
            return 'rapier';
          }
        },
      },
    },
  },
  server: {
    open: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
    },
  },
});