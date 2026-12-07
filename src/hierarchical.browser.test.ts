import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mount, toGraph } from 'wispgraph'
import { layoutHierarchical } from 'wispgraph/hierarchical'

// The Node test's fixture: a → b, then b → c and b → d.
const fixture = () =>
  toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
      { id: 'bd', source: 'b', target: 'd' },
    ],
  })

// Real workers, recorded as they start and end.
let workers: { ended: boolean }[] = []
beforeEach(() => {
  workers = []
  vi.stubGlobal(
    'Worker',
    class extends Worker {
      ended = false
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        workers.push(this)
      }
      terminate() {
        this.ended = true
        super.terminate()
      }
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

test('a worker lays out the graph and the view draws edges downward', async () => {
  const graph = fixture()
  await layoutHierarchical(graph)

  expect(workers).toEqual([expect.objectContaining({ ended: true })])
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 400px'
  const view = await mount(container, graph)
  const [a, b, c] = view.getNodes()
  expect(a.y).toBeLessThan(b.y)
  expect(b.y).toBeLessThan(c.y)
  view.destroy()
  container.remove()
})

test('aborting ends the worker and leaves the graph alone', async () => {
  const graph = fixture()
  const controller = new AbortController()
  const run = layoutHierarchical(graph, { signal: controller.signal })
  controller.abort()

  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers).toEqual([expect.objectContaining({ ended: true })])
  expect(graph.getNodeAttributes('a')).toEqual({})
})
