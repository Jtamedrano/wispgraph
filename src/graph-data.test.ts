import { MultiDirectedGraph, MultiGraph } from 'graphology'
import { expect, test } from 'vitest'
import { fromGraph, toGraph, type GraphData, type Metadata } from './index.js'

const json = `{
  "version": 1,
  "nodes": [
    { "id": "a", "kind": "file", "metadata": { "label": "A", "x": 1, "y": 2 } },
    { "id": "b" }
  ],
  "edges": [
    { "id": "e1", "source": "a", "target": "b", "kind": "imports", "metadata": { "weight": 2 } },
    { "id": "e2", "source": "a", "target": "b" }
  ]
}`

test('valid JSON round-trips through a graphology graph', () => {
  const data: GraphData = JSON.parse(json)
  const graph = toGraph(data)

  expect(graph.getNodeAttributes('a')).toEqual({ kind: 'file', label: 'A', x: 1, y: 2 })
  expect(graph.getEdgeAttributes('e1')).toEqual({ kind: 'imports', weight: 2 })
  expect(graph.source('e2')).toBe('a')
  expect(graph.target('e2')).toBe('b')
  expect(fromGraph(graph)).toEqual(data)
})

test('an empty graph round-trips', () => {
  const empty: GraphData = { version: 1, nodes: [], edges: [] }
  const graph = toGraph(empty)

  expect(graph.order).toBe(0)
  expect(fromGraph(graph)).toEqual(empty)
})

const valid = { version: 1, nodes: [{ id: 'a' }], edges: [] }
const edge = { id: 'e', source: 'a', target: 'a' }

test.each<[string, unknown, RegExp]>([
  ['not an object', null, /GraphData/],
  ['an unknown version', { ...valid, version: 2 }, /version/],
  ['missing nodes', { version: 1, edges: [] }, /nodes/],
  ['edges that are not a list', { ...valid, edges: {} }, /edges/],
  ['a node that is not an object', { ...valid, nodes: ['a'] }, /nodes\[0\]/],
  ['a numeric node id', { ...valid, nodes: [{ id: 1 }] }, /nodes\[0\]\.id/],
  ['a numeric kind', { ...valid, nodes: [{ id: 'a', kind: 1 }] }, /nodes\[0\]\.kind/],
  ['array metadata', { ...valid, nodes: [{ id: 'a', metadata: [] }] }, /nodes\[0\]\.metadata/],
  ['Map metadata', { ...valid, nodes: [{ id: 'a', metadata: new Map([['x', 1]]) }] }, /nodes\[0\]\.metadata/],
  ['kind inside metadata', { ...valid, nodes: [{ id: 'a', metadata: { kind: 'x' } }] }, /metadata\.kind/],
  ['an unknown top-level field', { ...valid, meta: {} }, /meta is not a field/],
  ['an attribute outside metadata', { ...valid, nodes: [{ id: 'a', label: 'A' }] }, /nodes\[0\]\.label is not a field/],
  ['an edge without an id', { ...valid, edges: [{ source: 'a', target: 'a' }] }, /edges\[0\]\.id/],
  ['an edge to a missing node', { ...valid, edges: [{ ...edge, target: 'z' }] }, /"z"/],
  ['a duplicate node id', { ...valid, nodes: [{ id: 'a' }, { id: 'a' }] }, /"a"/],
  ['a duplicate edge id', { ...valid, edges: [edge, edge] }, /"e"/],
])('rejects %s', (_, input, message) => {
  expect(() => toGraph(input)).toThrow(message)
})

test('fromGraph rejects a kind that is not a string', () => {
  const graph = new MultiDirectedGraph()
  graph.addNode('a', { kind: 5 })

  expect(() => fromGraph(graph)).toThrow(/kind/)
})

test('fromGraph rejects undirected edges', () => {
  const graph = new MultiGraph()
  graph.addNode('a')
  graph.addUndirectedEdge('a', 'a')

  expect(() => fromGraph(graph)).toThrow(/undirected/)
})

test('nested metadata is not shared between GraphData and the graph', () => {
  const data: GraphData = { version: 1, nodes: [{ id: 'a', metadata: { tags: ['x'] } }], edges: [] }
  const graph = toGraph(data)
  const out = fromGraph(graph)
  graph.getNodeAttribute('a', 'tags').push('y')

  expect(data.nodes[0].metadata).toEqual({ tags: ['x'] })
  expect(out.nodes[0].metadata).toEqual({ tags: ['x'] })
})

test('empty metadata comes back as no metadata', () => {
  const data: GraphData = { version: 1, nodes: [{ id: 'a', metadata: {} }], edges: [] }

  expect(fromGraph(toGraph(data)).nodes).toEqual([{ id: 'a' }])
})

test('fromGraph rejects graph attributes, which GraphData cannot hold', () => {
  const graph = new MultiDirectedGraph()
  graph.setAttribute('title', 'T')

  expect(() => fromGraph(graph)).toThrow(/graph attributes/)
})

const cycle: Record<string, unknown> = {}
cycle.self = cycle

test.each<[string, unknown]>([
  ['a function', () => {}],
  ['a Date', new Date(0)],
  ['a nested Map', [new Map()]],
  ['a BigInt', 1n],
  ['NaN', NaN],
  ['undefined', undefined],
  ['an array hole', new Array(1)],
  ['a cycle', cycle],
])('rejects %s in metadata, which JSON cannot hold', (_, x) => {
  const data = { version: 1, nodes: [{ id: 'a', metadata: { x } }], edges: [] }

  expect(() => toGraph(data)).toThrow(/Invalid GraphData: nodes\[0\]\.metadata must hold only JSON values/)
})

// Typecheck only: `tsc` fails if `Metadata` starts accepting non-JSON values.
// @ts-expect-error
const notJson: Metadata = { at: new Date(0) }
