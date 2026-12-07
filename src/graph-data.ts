import { MultiDirectedGraph } from 'graphology'
import type { AbstractGraph, Attributes } from 'graphology-types'

const VERSION = 1

export type Metadata = Record<string, unknown>

export interface GraphNode {
  id: string
  kind?: string
  metadata?: Metadata
}

export interface GraphEdge extends GraphNode {
  source: string
  target: string
}

export interface GraphData {
  version: typeof VERSION
  nodes: GraphNode[]
  edges: GraphEdge[]
}

// `satisfies` fails the typecheck if these lists drift from the types above.
const dataFields = { version: true, nodes: true, edges: true } satisfies Record<keyof GraphData, true>
const nodeFields = { id: true, kind: true, metadata: true } satisfies Record<keyof GraphNode, true>
const edgeFields = { ...nodeFields, source: true, target: true } satisfies Record<keyof GraphEdge, true>
const itemRules = {
  nodes: { fields: nodeFields, requiredStrings: ['id'] satisfies (keyof GraphNode)[] },
  edges: { fields: edgeFields, requiredStrings: ['id', 'source', 'target'] satisfies (keyof GraphEdge)[] },
}

/**
 * `metadata` keys and `kind` become flat graph attributes.
 * Throws on invalid input, so parsed JSON can be passed straight in.
 * Invalid means breaking the GraphData rules; text that does not parse is `JSON.parse`'s error.
 * Metadata must hold only JSON values and is deep-copied. Empty metadata is the same as none.
 */
export function toGraph(data: unknown): MultiDirectedGraph {
  validate(data)
  const graph = new MultiDirectedGraph()
  const { nodes, edges } = structuredClone(data)
  for (const node of nodes) {
    graph.addNode(node.id, toAttributes(node))
  }
  for (const edge of edges) {
    graph.addEdgeWithKey(edge.id, edge.source, edge.target, toAttributes(edge))
  }
  return graph
}

/** Every attribute except `kind` goes back into `metadata`. */
export function fromGraph(graph: AbstractGraph): GraphData {
  check(graph.undirectedSize === 0, 'undirected edges are not supported')
  check(Object.keys(graph.getAttributes()).length === 0, 'graph attributes are not supported')
  const data: GraphData = {
    version: VERSION,
    nodes: graph.mapNodes((id, attrs) => ({ id, ...fromAttributes(attrs) })),
    edges: graph.mapEdges((id, attrs, source, target) => ({ id, source, target, ...fromAttributes(attrs) })),
  }
  validate(data)
  return structuredClone(data)
}

// Duplicate ids and edges to missing nodes are left to graphology, which throws on both.
function validate(data: unknown): asserts data is GraphData {
  check(isObject(data), 'expected an object')
  check(data.version === VERSION, `version must be ${VERSION}`)
  checkFields(data, dataFields, '')
  for (const [name, { fields, requiredStrings }] of Object.entries(itemRules)) {
    const items = data[name]
    check(Array.isArray(items), `${name} must be an array`)
    items.forEach((item: unknown, i) => {
      const path = `${name}[${i}]`
      check(isObject(item), `${path} must be an object`)
      checkFields(item, fields, `${path}.`)
      for (const key of requiredStrings) {
        check(typeof item[key] === 'string', `${path}.${key} must be a string`)
      }
      const { kind, metadata } = item
      check(kind === undefined || typeof kind === 'string', `${path}.kind must be a string`)
      check(metadata === undefined || isObject(metadata), `${path}.metadata must be an object`)
      check(metadata === undefined || !('kind' in metadata), `${path}.metadata.kind is reserved; use ${path}.kind`)
      check(metadata === undefined || isJson(metadata), `${path}.metadata must hold only JSON values`)
    })
  }
}

// Anything else would be silently lost, e.g. a `label` written outside `metadata`.
function checkFields(value: object, allowed: object, path: string): void {
  for (const key of Object.keys(value)) {
    check(Object.hasOwn(allowed, key), `${path}${key} is not a field`)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  // Only plain objects: a Map or class instance would lose its contents.
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// Anything JSON cannot hold would be lost or changed by `JSON.stringify`.
function isJson(value: unknown, ancestors = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (!Array.isArray(value) && !isObject(value)) return false
  if (ancestors.has(value)) return false
  ancestors.add(value)
  // `Array.from` turns holes into `undefined`, which `every` would otherwise skip.
  const children: unknown[] = Array.isArray(value) ? Array.from(value) : Object.values(value)
  const ok = children.every((child) => isJson(child, ancestors))
  ancestors.delete(value)
  return ok
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new TypeError(`Invalid GraphData: ${message}`)
}

function toAttributes({ kind, metadata }: GraphNode): Attributes {
  return kind === undefined ? { ...metadata } : { ...metadata, kind }
}

function fromAttributes({ kind, ...metadata }: Attributes): Pick<GraphNode, 'kind' | 'metadata'> {
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(Object.keys(metadata).length ? { metadata } : {}),
  }
}
