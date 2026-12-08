import { expect, test, vi } from 'vitest'
import { start } from './main.js'

test('the installed package mounts a view and runs both layouts in workers', async () => {
  // Organic layout resolves on a timer, so only a message shows that its worker ran.
  const answered = new Set<Worker>()
  vi.stubGlobal(
    'Worker',
    class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.addEventListener('message', () => answered.add(this))
      }
    },
  )
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 400px'

  const { graph, view } = await start(container)

  expect(answered.size).toBe(2)
  expect(view.getNodes().map(({ id }) => id)).toEqual(['a', 'b'])
  // Only the hierarchical layout puts `a` straight above `b`.
  expect(graph.getNodeAttribute('a', 'x')).toBe(graph.getNodeAttribute('b', 'x'))
  expect(graph.getNodeAttribute('a', 'y')).toBeGreaterThan(graph.getNodeAttribute('b', 'y'))
  view.destroy()
})
