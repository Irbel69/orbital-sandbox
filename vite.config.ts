import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

function copyLegacy(): Plugin {
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'copy-legacy',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      cpSync(resolve(root, 'legacy'), resolve(outDir, 'legacy'), { recursive: true });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), copyLegacy()],
  worker: { format: 'es' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
  },
});
