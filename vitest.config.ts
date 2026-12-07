import { playwright } from '@vitest/browser-playwright'
import { configDefaults, defineConfig } from 'vitest/config'

const browserTests = 'src/**/*.browser.test.ts'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', include: ['src/**/*.test.ts', 'example/**/*.test.ts'], exclude: [...configDefaults.exclude, browserTests] } },
      {
        // Pre-bundled up front, so Vite does not reload a test midway on a cold cache.
        optimizeDeps: { include: ['graphology', 'graphology-layout-forceatlas2', 'graphology-layout-forceatlas2/worker.js', 'sigma', 'elkjs/lib/elk-api.js', 'elkjs/lib/elk.bundled.js'] },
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
