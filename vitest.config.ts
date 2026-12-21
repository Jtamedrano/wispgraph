import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { configDefaults, defineConfig } from 'vitest/config'

const browserTests = 'src/**/*.browser.test.ts'

export default defineConfig({
  test: {
    projects: [
      {
        // The example imports wispgraph by name, and `exports` points at the built `dist/`.
        resolve: { alias: [{ find: /^wispgraph$/, replacement: fileURLToPath(new URL('src/index.ts', import.meta.url)) }] },
        test: { name: 'node', include: ['src/**/*.test.ts', 'example/**/*.test.ts'], exclude: [...configDefaults.exclude, browserTests] },
      },
      {
        // Pre-bundled up front, so Vite does not reload a test midway on a cold cache.
        optimizeDeps: { include: ['graphology', 'graphology-layout-forceatlas2', 'graphology-layout-forceatlas2/worker.js', 'sigma', 'sigma/rendering', 'sigma/utils', 'elkjs/lib/elk-api.js', 'elkjs/lib/elk.bundled.js', 'elkjs/lib/elk-worker.min.js'] },
        test: {
          name: 'browser',
          include: [browserTests],
          // The files share one mouse, keyboard focus, and emulated media settings.
          fileParallelism: false,
          browser: { enabled: true, headless: true, provider: playwright(), instances: [{ browser: 'chromium' }] },
        },
      },
    ],
  },
})
