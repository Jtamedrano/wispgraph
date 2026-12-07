import type { GraphData } from 'wispgraph'

const nodeKinds = ['service', 'library', 'database', 'job']
const edgeKinds = ['calls', 'reads']
const LAYERS = 8

/** A layered directed acyclic graph with clusters. The same size and seed give the same graph. */
export function generate(size: number, seed = 1): GraphData {
  let state = seed
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  const below = (n: number) => Math.floor(random() * n)

  // 4, 13 and 40 clusters at the preset sizes, each with nodes in every layer.
  const clusters = Math.max(1, Math.round(Math.sqrt(size) / 2.5))
  const layerStart = (layer: number) => Math.ceil((layer * size) / LAYERS)
  const data: GraphData = { version: 1, nodes: [], edges: [] }
  for (let layer = 0; layer < LAYERS; layer++) {
    for (let i = layerStart(layer); i < layerStart(layer + 1); i++) {
      data.nodes.push({ id: `n${i}`, kind: nodeKinds[below(nodeKinds.length)], metadata: { weight: 1 + below(10) } })
      if (!layer) continue
      // One or two edges from the layer before, nearly all from within the node's cluster (`i % clusters`).
      const from = layerStart(layer - 1)
      const width = layerStart(layer) - from
      const sources = new Set<number>() // a set, so that no two edges lie on top of each other
      for (let tries = 1 + below(2); tries > 0; tries--) {
        let source = from + below(width)
        if (random() < 0.97) {
          source += (i % clusters) - (source % clusters)
          if (source < from) source += clusters
          if (source >= from + width) source -= clusters
        }
        sources.add(source)
      }
      for (const source of sources) {
        data.edges.push({ id: `e${data.edges.length}`, source: `n${source}`, target: `n${i}`, kind: edgeKinds[below(edgeKinds.length)] })
      }
    }
  }
  return data
}
