import { expect, test, vi } from 'vitest'
import { layoutOrganic, toGraph } from './index.js'

const fixture = () =>
  toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
    ],
  })

const positions = (graph: ReturnType<typeof fixture>) =>
  graph.mapNodes((_, { x, y }) => [x, y] as [number, number])

test('places every node', async () => {
  const graph = fixture()
  await layoutOrganic(graph, { worker: false })

  expect(positions(graph).flat().every(Number.isFinite)).toBe(true)
  expect(new Set(positions(graph).map(String)).size).toBe(3)
})

const layoutPositions = async (seed?: number) => {
  const graph = fixture()
  await layoutOrganic(graph, { worker: false, seed })
  return positions(graph)
}

test('the same seed gives the same layout', async () => {
  expect(await layoutPositions()).toEqual(await layoutPositions())
  expect(await layoutPositions(7)).toEqual(await layoutPositions(7))
  expect(await layoutPositions(7)).not.toEqual(await layoutPositions())
})

test('positioned nodes start where they are', async () => {
  const graph = toGraph({
    version: 1,
    nodes: [{ id: 'a', metadata: { x: 100, y: -50 } }, { id: 'b' }],
    edges: [],
  })
  // A huge `slowDown` all but freezes the nodes, so each ends where it started.
  await layoutOrganic(graph, { worker: false, advanced: { slowDown: 1e12 } })

  expect(graph.getNodeAttribute('a', 'x')).toBeCloseTo(100)
  expect(graph.getNodeAttribute('a', 'y')).toBeCloseTo(-50)
  expect(Number.isFinite(graph.getNodeAttribute('b', 'x'))).toBe(true)
})

const aborted = { name: 'AbortError' }

test('a signal aborted before the run rejects and leaves the graph alone', async () => {
  const graph = fixture()
  const signal = AbortSignal.abort()

  await expect(layoutOrganic(graph, { worker: false, signal })).rejects.toMatchObject(aborted)
  expect(graph.getNodeAttributes('a')).toEqual({})
})

test('aborting right after the call rejects', async () => {
  const controller = new AbortController()
  const run = layoutOrganic(fixture(), { worker: false, signal: controller.signal })
  controller.abort('no longer needed')

  await expect(run).rejects.toMatchObject(aborted)
})

// Inside a web worker `Worker` exists but `window`, which ForceAtlas2 needs to start one, does not.
test('falls back to a synchronous run where there is no `window`', async () => {
  vi.stubGlobal('Worker', class {})
  const graph = fixture()
  await layoutOrganic(graph)
  vi.unstubAllGlobals()

  expect(positions(graph).flat().every(Number.isFinite)).toBe(true)
})

test('settings ForceAtlas2 rejects leave no listener on the graph', async () => {
  // Enough of a browser to reach the worker run; the settings are rejected before a worker starts.
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('window', {})
  const graph = fixture()
  const run = layoutOrganic(graph, { advanced: { gravity: -1 } })

  await expect(run).rejects.toThrow(/gravity/)
  expect(graph.listenerCount('nodeAdded')).toBe(0)
  vi.unstubAllGlobals()
})

test('drops the edge routes of an earlier hierarchical layout, which the moved nodes no longer fit', async () => {
  const graph = fixture()
  graph.setEdgeAttribute('ab', 'route', [[0, 0], [1, 1]])
  await layoutOrganic(graph, { worker: false })

  expect(graph.hasEdgeAttribute('ab', 'route')).toBe(false)
})
