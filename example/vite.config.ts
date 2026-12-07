import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const src = (file: string) => fileURLToPath(new URL(`../src/${file}`, import.meta.url))

export default defineConfig({
  // `/wispgraph/` for GitHub Pages.
  base: process.env.BASE_PATH ?? '/',
  resolve: {
    alias: [
      { find: /^wispgraph$/, replacement: src('index.ts') },
      { find: /^wispgraph\/hierarchical$/, replacement: src('hierarchical.ts') },
    ],
  },
})
