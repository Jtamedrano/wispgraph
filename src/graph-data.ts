import { MultiDirectedGraph } from 'graphology'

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
 */
export function toGraph(data: GraphData): MultiDirectedGraph {
  validate(data)
  const graph = new MultiDirectedGraph()
  for (const { id, kind, metadata } of data.nodes) {
    graph.addNode(id, attributes(kind, metadata))
  }
  for (const { id, source, target, kind, metadata } of data.edges) {
    graph.addEdgeWithKey(id, source, target, attributes(kind, metadata))
  }
  return graph
}

/** Every attribute except `kind` goes back into `metadata`. */
export function fromGraph(graph: MultiDirectedGraph): GraphData {
  return {
    version: 1,
    nodes: graph.mapNodes((id, attrs) => ({ id, ...fields(attrs) })),
    edges: graph.mapEdges((id, attrs, source, target) => ({ id, source, target, ...fields(attrs) })),
  }
}

// Duplicate ids and edges to missing nodes are left to graphology, which throws on both.
function validate(data: unknown): void {
  check(isObject(data), 'expected an object')
  check(data.version === 1, 'version must be 1')
  for (const list of ['nodes', 'edges'] as const) {
    const items = data[list]
    check(Array.isArray(items), `${list} must be an array`)
    items.forEach((item: unknown, i) => {
      const at = `${list}[${i}]`
      check(isObject(item), `${at} must be an object`)
      for (const key of list === 'nodes' ? ['id'] : ['id', 'source', 'target']) {
        check(typeof item[key] === 'string', `${at}.${key} must be a string`)
      }
      const { kind, metadata } = item
      check(kind === undefined || typeof kind === 'string', `${at}.kind must be a string`)
      check(metadata === undefined || isObject(metadata), `${at}.metadata must be an object`)
      check(metadata === undefined || !('kind' in metadata), `${at}.metadata.kind is reserved; use ${at}.kind`)
    })
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new TypeError(`Invalid GraphData: ${message}`)
}

function attributes(kind: string | undefined, metadata: Metadata | undefined): Metadata {
  return kind === undefined ? { ...metadata } : { ...metadata, kind }
}

function fields({ kind, ...metadata }: Metadata): { kind?: string; metadata?: Metadata } {
  return {
    ...(kind === undefined ? {} : { kind: kind as string }),
    ...(Object.keys(metadata).length ? { metadata } : {}),
  }
}
