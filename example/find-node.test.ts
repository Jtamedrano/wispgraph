import { MultiDirectedGraph } from 'graphology'
import { expect, test } from 'vitest'
import { findNode } from './find-node.js'

const graph = new MultiDirectedGraph()
graph.addNode('a', { label: 'Camera Helpers' })
graph.addNode('b', { label: 'Camera' })
graph.addNode('core/Mouse.ts')
graph.addNode('d', { label: 'Pointer' })

test('finds a node by its label, ignoring case', () => {
  expect(findNode(graph, 'pOINTER')).toBe('d')
})

test('takes the exact match over an earlier label that only contains the text', () => {
  expect(findNode(graph, 'camera')).toBe('b')
})

test('else takes the first label containing the text', () => {
  expect(findNode(graph, 'amer')).toBe('a')
})

test('matches a node without a label by its id', () => {
  expect(findNode(graph, 'mouse')).toBe('core/Mouse.ts')
})

test('finds nothing when no label contains the text, or there is no text', () => {
  expect(findNode(graph, 'touch')).toBeUndefined()
  expect(findNode(graph, '  ')).toBeUndefined()
})
