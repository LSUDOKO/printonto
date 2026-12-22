import { defineConfig } from 'vite';

// Relative paths, so the built site works from any folder, including GitHub Pages.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 900 }, test: { include: ['test/*.test.ts'], testTimeout: 30_000 } } as Parameters<typeof defineConfig>[0]);
