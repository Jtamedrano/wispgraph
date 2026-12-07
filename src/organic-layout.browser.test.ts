import { afterEach, expect, test } from 'vitest'
import { emulateReducedMotion } from './emulate-reduced-motion.js'
import { layoutOrganic, toGraph } from './index.js'

afterEach(() => emulateReducedMotion(false))

const fixture = () =>
  toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
    ],
  })

const positions = (graph: ReturnType<typeof fixture>) => graph.mapNodes((_, { x, y }) => [x, y]).flat()

// A synchronous run writes the graph twice (start positions, result); a worker keeps writing.
const countWrites = (graph: ReturnType<typeof fixture>) => {
  const count = { writes: 0 }
  graph.on('eachNodeAttributesUpdated', () => count.writes++)
  return count
}

test('the worker keeps writing positions until `duration` is up', async () => {
  const graph = fixture()
  const count = countWrites(graph)
  const started = performance.now()
  await layoutOrganic(graph)

  expect(performance.now() - started).toBeGreaterThanOrEqual(1990)
  expect(count.writes).toBeGreaterThan(2)
  expect(positions(graph).every(Number.isFinite)).toBe(true)
})

test('aborting stops the worker', async () => {
  const graph = fixture()
  const count = countWrites(graph)
  const controller = new AbortController()
  const run = layoutOrganic(graph, { duration: 60_000, signal: controller.signal })
  setTimeout(() => controller.abort(), 100)

  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  const writes = count.writes
  expect(writes).toBeGreaterThan(2)

  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(count.writes).toBe(writes)
})

test('nodes added during the run are placed too', async () => {
  const graph = fixture()
  const run = layoutOrganic(graph, { duration: 300 })
  setTimeout(() => {
    graph.addNode('d')
    graph.addEdge('c', 'd')
  }, 100)
  await run

  expect(positions(graph).every(Number.isFinite)).toBe(true)
})

// Positioned, so that a result which never reached the graph would show: the nodes would not have moved.
const bunched = () => {
  const graph = fixture()
  graph.nodes().forEach((node, i) => graph.mergeNodeAttributes(node, { x: i, y: i * i }))
  return graph
}

test('with reduced motion, positions are written once, at the end', async () => {
  await emulateReducedMotion(true)
  for (const worker of [true, false]) {
    const graph = bunched()
    const start = positions(graph)
    const count = countWrites(graph)
    const run = layoutOrganic(graph, { worker, duration: 300 })
    expect(count.writes).toBe(0)
    await run

    expect(count.writes).toBe(1)
    expect(positions(graph)).not.toEqual(start)
    expect(positions(graph).every(Number.isFinite)).toBe(true)
  }
})

test('reduced motion does not change the layout reached', async () => {
  const usual = fixture()
  await layoutOrganic(usual, { worker: false })

  await emulateReducedMotion(true)
  const reduced = fixture()
  await layoutOrganic(reduced, { worker: false })

  expect(positions(reduced)).toEqual(positions(usual))
})

test('with reduced motion, an abort still leaves the positions reached', async () => {
  await emulateReducedMotion(true)
  const graph = bunched()
  const start = positions(graph)
  const count = countWrites(graph)
  const controller = new AbortController()
  const run = layoutOrganic(graph, { duration: 60_000, signal: controller.signal })
  setTimeout(() => controller.abort(), 100)

  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  expect(count.writes).toBe(1)
  expect(positions(graph)).not.toEqual(start)
  expect(positions(graph).every(Number.isFinite)).toBe(true)
})

test('with reduced motion, nothing is written once `abort` has returned', async () => {
  await emulateReducedMotion(true)
  const graph = fixture()
  const controller = new AbortController()
  const run = layoutOrganic(graph, { duration: 60_000, signal: controller.signal })
  await new Promise((resolve) => setTimeout(resolve, 100))

  controller.abort()
  graph.setNodeAttribute('a', 'x', 999)

  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  expect(graph.getNodeAttribute('a', 'x')).toBe(999)
})

test('with reduced motion, nodes added or removed during the run are no trouble', async () => {
  await emulateReducedMotion(true)
  const graph = fixture()
  const run = layoutOrganic(graph, { duration: 300 })
  setTimeout(() => {
    graph.addNode('d')
    graph.dropNode('a')
  }, 100)
  await run

  expect(graph.nodes()).toEqual(['b', 'c', 'd'])
  expect(positions(graph).every(Number.isFinite)).toBe(true)
})
