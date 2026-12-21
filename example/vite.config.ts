import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const src = (file: string) => fileURLToPath(new URL(`../src/${file}`, import.meta.url))

export default defineConfig({
  // `/wispgraph/` for GitHub Pages.
  base: process.env.BASE_PATH ?? '/',
  // The build strips license headers, and ADR 0001 says the demo must keep elkjs's notices.
  build: { license: { fileName: 'licenses.txt' } },
  // Bundled at start: found late, Vite rebuilds its cache and the running layout worker keeps a stale import (504).
  optimizeDeps: { include: ['elkjs/lib/elk-worker.min.js'] },
  resolve: {
    alias: [
      { find: /^wispgraph$/, replacement: src('index.ts') },
      { find: /^wispgraph\/hierarchical$/, replacement: src('hierarchical.ts') },
    ],
  },
})
