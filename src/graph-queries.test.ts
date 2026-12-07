import { expect, test } from 'vitest'
import { matchNodes, neighborhood, toGraph } from './index.js'

// a -> b <- c -> d, a -> c, and e on its own
const graph = toGraph({
  version: 1,
  nodes: [{ id: 'a', kind: 'file' }, { id: 'b' }, { id: 'c', kind: 'file' }, { id: 'd' }, { id: 'e' }],
  edges: [
    { id: 'ab', source: 'a', target: 'b' },
    { id: 'cb', source: 'c', target: 'b' },
    { id: 'cd', source: 'c', target: 'd' },
    { id: 'ac', source: 'a', target: 'c' },
  ],
})

test('a neighborhood is the nodes within the hops, either direction, and the edges between them', () => {
  expect(neighborhood(graph, 'b', 0)).toEqual({ nodes: ['b'], edges: [] })
  expect(neighborhood(graph, 'b', 1)).toEqual({ nodes: ['b', 'a', 'c'], edges: ['ab', 'cb', 'ac'] })
  expect(neighborhood(graph, 'b', 2)).toEqual({ nodes: ['b', 'a', 'c', 'd'], edges: ['ab', 'cb', 'cd', 'ac'] })
  expect(neighborhood(graph, 'nope', 1)).toEqual({ nodes: [], edges: [] })
})

test('a neighborhood does not reach through, or start at, a node that is left out', () => {
  expect(neighborhood(graph, 'a', 3, (id) => id !== 'c')).toEqual({ nodes: ['a', 'b'], edges: ['ab'] })
  expect(neighborhood(graph, 'a', 1, (id) => id !== 'a')).toEqual({ nodes: [], edges: [] })
})

test('matchNodes gives the ids of the nodes that pass', () => {
  expect(matchNodes(graph, ({ kind }) => kind === 'file')).toEqual(['a', 'c'])
  expect(matchNodes(graph, (_, id) => id > 'c')).toEqual(['d', 'e'])
})
