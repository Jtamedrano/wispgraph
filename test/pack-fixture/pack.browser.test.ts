import { expect, test, vi } from 'vitest'
import { start } from './main.js'

test('the installed package mounts a view and runs both layouts in workers', async () => {
  let workers = 0
  vi.stubGlobal(
    'Worker',
    class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        workers++
      }
    },
  )
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 400px'

  const { graph, view } = await start(container)

  expect(workers).toBe(2)
  expect(view.getNodes().map(({ id }) => id)).toEqual(['a', 'b'])
  // Only the hierarchical layout puts `a` straight above `b`.
  expect(graph.getNodeAttribute('a', 'x')).toBe(graph.getNodeAttribute('b', 'x'))
  expect(graph.getNodeAttribute('a', 'y')).toBeGreaterThan(graph.getNodeAttribute('b', 'y'))
  view.destroy()
})
