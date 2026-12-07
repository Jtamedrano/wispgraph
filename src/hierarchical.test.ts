import { MultiGraph } from 'graphology'
import { expect, test } from 'vitest'
import { toGraph } from 'wispgraph'
import { layoutHierarchical } from 'wispgraph/hierarchical'

// a → b, then b → c and b → d.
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

const at = (graph: ReturnType<typeof fixture>, node: string) => graph.getNodeAttributes(node) as { x: number; y: number }

test('places nodes in layers following edge direction, downward on screen', async () => {
  const graph = fixture()
  await layoutHierarchical(graph)

  // A view draws `y` upward, so a later layer has a smaller `y`.
  expect(at(graph, 'a').y).toBeGreaterThan(at(graph, 'b').y)
  expect(at(graph, 'b').y).toBeGreaterThan(at(graph, 'c').y)
  expect(at(graph, 'c').y).toBe(at(graph, 'd').y)
  expect(at(graph, 'c').x).not.toBe(at(graph, 'd').x)
})

const layerGap = (graph: ReturnType<typeof fixture>) => at(graph, 'a').y - at(graph, 'b').y

test('`direction` turns the layers', async () => {
  const later = async (direction: 'up' | 'left' | 'right') => {
    const graph = fixture()
    await layoutHierarchical(graph, { direction })
    return { x: at(graph, 'b').x - at(graph, 'a').x, y: at(graph, 'b').y - at(graph, 'a').y }
  }

  expect((await later('up')).y).toBeGreaterThan(0)
  expect((await later('right')).x).toBeGreaterThan(0)
  expect((await later('left')).x).toBeLessThan(0)
})

test('`nodeSize`, `layerSpacing` and `nodeSpacing` set the distances', async () => {
  const graph = fixture()
  await layoutHierarchical(graph, { nodeSize: 4, layerSpacing: 100, nodeSpacing: 30 })

  expect(layerGap(graph)).toBe(104)
  expect(Math.abs(at(graph, 'c').x - at(graph, 'd').x)).toBe(34)
})

test('`size` attributes are ignored and old positions overwritten', async () => {
  const plain = fixture()
  const graph = fixture()
  graph.updateEachNodeAttributes((_, attributes) => ({ ...attributes, size: 500, x: 999, y: 999 }))
  await layoutHierarchical(plain)
  await layoutHierarchical(graph)

  expect(graph.mapNodes((_, { x, y }) => [x, y])).toEqual(plain.mapNodes((_, { x, y }) => [x, y]))
})

test('`advanced` passes engine options through', async () => {
  const graph = fixture()
  await layoutHierarchical(graph, { advanced: { 'elk.direction': 'UP' } })

  expect(layerGap(graph)).toBeLessThan(0)
})

test('undirected and parallel edges are laid out source → target', async () => {
  const graph = new MultiGraph()
  graph.addNode('root')
  graph.addNode('')
  graph.addUndirectedEdge('root', '')
  graph.addUndirectedEdge('root', '')
  await layoutHierarchical(graph)

  expect(graph.getNodeAttribute('root', 'y')).toBeGreaterThan(graph.getNodeAttribute('', 'y'))
})

const aborted = { name: 'AbortError' }

test('a signal aborted before the run rejects and leaves the graph alone', async () => {
  const graph = fixture()

  await expect(layoutHierarchical(graph, { signal: AbortSignal.abort() })).rejects.toMatchObject(aborted)
  expect(graph.getNodeAttributes('a')).toEqual({})
})

test('aborting right after the call rejects and leaves the graph alone', async () => {
  const graph = fixture()
  const controller = new AbortController()
  const run = layoutHierarchical(graph, { signal: controller.signal })
  controller.abort('no longer needed')

  await expect(run).rejects.toMatchObject(aborted)
  expect(graph.getNodeAttributes('a')).toEqual({})
})

test('nodes dropped or added during the run do not break it', async () => {
  const graph = fixture()
  const run = layoutHierarchical(graph)
  graph.dropNode('d')
  graph.addNode('e')
  await run

  expect(Number.isFinite(at(graph, 'c').x)).toBe(true)
  expect(graph.getNodeAttributes('e')).toEqual({})
})
