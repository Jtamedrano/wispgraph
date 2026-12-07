import { expect, test } from 'vitest'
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

const run = async (seed?: number) => {
  const graph = fixture()
  await layoutOrganic(graph, { worker: false, seed })
  return positions(graph)
}

test('the same seed gives the same layout', async () => {
  expect(await run()).toEqual(await run())
  expect(await run(7)).toEqual(await run(7))
  expect(await run(7)).not.toEqual(await run())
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
