import { MultiGraph } from 'graphology'
import { expect, test } from 'vitest'
import { toGraph } from './index.js'
import { layoutHierarchical } from './hierarchical.js'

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

test('a node\'s own `width` and `height` set the room it takes, `nodeSize` stands in for either one missing', async () => {
  const graph = fixture()
  graph.mergeNodeAttributes('c', { width: 100 })
  graph.mergeNodeAttributes('d', { width: 60, height: 10 })
  graph.mergeNodeAttributes('b', { height: 40 })
  await layoutHierarchical(graph, { nodeSize: 10, layerSpacing: 50, nodeSpacing: 20 })

  // Centers sit half of each width plus the spacing apart.
  expect(Math.abs(at(graph, 'c').x - at(graph, 'd').x)).toBe(100 / 2 + 60 / 2 + 20)
  // a is 10 tall (nodeSize), b is 40.
  expect(layerGap(graph)).toBe(10 / 2 + 40 / 2 + 50)
})

test('a `width` or `height` that is not a positive number is ignored', async () => {
  const plain = fixture()
  const graph = fixture()
  graph.updateEachNodeAttributes((_, attributes) => ({ ...attributes, width: -5, height: '40' }))
  await layoutHierarchical(plain)
  await layoutHierarchical(graph)

  expect(graph.mapNodes((_, { x, y }) => [x, y])).toEqual(plain.mapNodes((_, { x, y }) => [x, y]))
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

type Point = [number, number]
const routeOf = (graph: ReturnType<typeof fixture>, edge: string) => graph.getEdgeAttribute(edge, 'route') as Point[]

test('each edge gets a `route`: points from its source to its target, in the nodes\' coordinates', async () => {
  const graph = fixture()
  await layoutHierarchical(graph, { nodeSize: 10 })

  for (const edge of graph.edges()) {
    const route = routeOf(graph, edge)
    const source = at(graph, graph.source(edge))
    const target = at(graph, graph.target(edge))
    expect(route.length).toBeGreaterThanOrEqual(2)
    // Down the screen is down in `y`, as for nodes: it leaves the bottom of the source and meets the top of the target.
    expect(route[0][1]).toBeCloseTo(source.y - 5)
    expect(route.at(-1)![1]).toBeCloseTo(target.y + 5)
    expect(Math.abs(route[0][0] - source.x)).toBeLessThanOrEqual(5)
    expect(Math.abs(route.at(-1)![0] - target.x)).toBeLessThanOrEqual(5)
  }
})

test('a route of an edge that skips a layer goes around the node in between', async () => {
  const graph = toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
      { id: 'ac', source: 'a', target: 'c' },
    ],
  })
  await layoutHierarchical(graph, { nodeSize: 10 })

  const b = at(graph, 'b')
  const route = routeOf(graph, 'ac')
  expect(route.length).toBeGreaterThan(2)
  // Routes are orthogonal: every leg is horizontal or vertical. None crosses b's box.
  for (const [[x1, y1], [x2, y2]] of route.slice(1).map((point, i) => [route[i], point])) {
    expect(x1 === x2 || y1 === y2).toBe(true)
    const crosses = Math.max(x1, x2) > b.x - 5 && Math.min(x1, x2) < b.x + 5 && Math.max(y1, y2) > b.y - 5 && Math.min(y1, y2) < b.y + 5
    expect(crosses).toBe(false)
  }
})

test('a run overwrites old routes, and drops that of a self-loop', async () => {
  const graph = fixture()
  graph.setEdgeAttribute('ab', 'route', [[1, 1], [2, 2]])
  graph.addEdgeWithKey('loop', 'c', 'c', { route: [[3, 3], [4, 4]] })
  await layoutHierarchical(graph)

  expect(routeOf(graph, 'ab')).not.toEqual([[1, 1], [2, 2]])
  expect(graph.hasEdgeAttribute('loop', 'route')).toBe(false)
})
