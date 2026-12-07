import { MultiDirectedGraph } from 'graphology'
import type { Attributes } from 'graphology-types'

export type Metadata = Record<string, unknown>

export interface GraphNode {
  id: string
  kind?: string
  metadata?: Metadata
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  kind?: string
  metadata?: Metadata
}

export interface GraphData {
  version: 1
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/**
 * `metadata` keys and `kind` become flat graph attributes.
 * Throws on invalid input, so parsed JSON can be passed straight in.
 * Metadata is deep-copied. Empty metadata is the same as none.
 */
export function toGraph(data: GraphData): MultiDirectedGraph {
  validate(data)
  const graph = new MultiDirectedGraph()
  const { nodes, edges } = structuredClone(data)
  for (const { id, kind, metadata } of nodes) {
    graph.addNode(id, toAttributes(kind, metadata))
  }
  for (const { id, source, target, kind, metadata } of edges) {
    graph.addEdgeWithKey(id, source, target, toAttributes(kind, metadata))
  }
  return graph
}

/** Every attribute except `kind` goes back into `metadata`. */
export function fromGraph(graph: MultiDirectedGraph): GraphData {
  check(graph.undirectedSize === 0, 'undirected edges are not supported')
  const data: GraphData = {
    version: 1,
    nodes: graph.mapNodes((id, attrs) => ({ id, ...fromAttributes(attrs) })),
    edges: graph.mapEdges((id, attrs, source, target) => ({ id, source, target, ...fromAttributes(attrs) })),
  }
  validate(data)
  return structuredClone(data)
}

// Duplicate ids and edges to missing nodes are left to graphology, which throws on both.
function validate(data: unknown): void {
  check(isObject(data), 'expected an object')
  check(data.version === 1, 'version must be 1')
  checkFields(data, ['version', 'nodes', 'edges'], '')
  const idFields = { nodes: ['id'], edges: ['id', 'source', 'target'] }
  for (const [name, ids] of Object.entries(idFields)) {
    const items = data[name]
    check(Array.isArray(items), `${name} must be an array`)
    items.forEach((item: unknown, i) => {
      const at = `${name}[${i}]`
      check(isObject(item), `${at} must be an object`)
      checkFields(item, [...ids, 'kind', 'metadata'], `${at}.`)
      for (const key of ids) {
        check(typeof item[key] === 'string', `${at}.${key} must be a string`)
      }
      const { kind, metadata } = item
      check(kind === undefined || typeof kind === 'string', `${at}.kind must be a string`)
      check(metadata === undefined || isObject(metadata), `${at}.metadata must be an object`)
      check(metadata === undefined || !('kind' in metadata), `${at}.metadata.kind is reserved; use ${at}.kind`)
    })
  }
}

// Anything else would be silently lost, e.g. a `label` written outside `metadata`.
function checkFields(value: object, allowed: string[], path: string): void {
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), `${path}${key} is not a field`)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new TypeError(`Invalid GraphData: ${message}`)
}

function toAttributes(kind: string | undefined, metadata: Metadata | undefined): Attributes {
  return kind === undefined ? { ...metadata } : { ...metadata, kind }
}

function fromAttributes({ kind, ...metadata }: Attributes): { kind?: string; metadata?: Metadata } {
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(Object.keys(metadata).length ? { metadata } : {}),
  }
}
