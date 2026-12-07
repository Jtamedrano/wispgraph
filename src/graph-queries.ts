import type { AbstractGraph, Attributes } from 'graphology-types'

export type NodePredicate = (attributes: Attributes, id: string) => boolean

/** The ids of the nodes that pass `predicate`. */
export function matchNodes(graph: AbstractGraph, predicate: NodePredicate): string[] {
  return graph.filterNodes((id, attributes) => predicate(attributes, id))
}

/**
 * The node `id`, every node within `depth` hops of it in either direction, and the edges between them.
 * A node `include` rejects is left out and not passed through. Empty if `id` is not a node or is left out.
 */
export function neighborhood(
  graph: AbstractGraph,
  id: string,
  depth: number,
  include: (id: string) => boolean = () => true,
): { nodes: string[]; edges: string[] } {
  if (!graph.hasNode(id) || !include(id)) return { nodes: [], edges: [] }
  const nodes = new Set([id])
  let ring = [id]
  for (let hop = 0; hop < depth && ring.length; hop++) {
    const next: string[] = []
    for (const node of ring) {
      graph.forEachNeighbor(node, (neighbor) => {
        if (nodes.has(neighbor) || !include(neighbor)) return
        nodes.add(neighbor)
        next.push(neighbor)
      })
    }
    ring = next
  }
  const edges = graph.filterEdges((_, __, source, target) => nodes.has(source) && nodes.has(target))
  return { nodes: [...nodes], edges }
}
