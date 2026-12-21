import elkApi from 'elkjs/lib/elk-api.js'
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api.js'
import type { AbstractGraph } from 'graphology-types'
import { abortError, throwIfAborted } from './abort.js'

// CommonJS package whose types say `export default`, which `nodenext` reads one level too deep.
const Elk = elkApi as unknown as typeof elkApi.default

export interface HierarchicalLayoutOptions {
  /** Which way edges point. Default `'down'`. */
  direction?: 'down' | 'right' | 'up' | 'left'
  /** Gap between one layer and the next. Default 50. */
  layerSpacing?: number
  /** Gap between neighbors in a layer. Default 20. */
  nodeSpacing?: number
  /**
   * Side of the square a node takes up when it has no `width` or `height` attribute of its own. Default 10.
   * A node's positive numeric `width` and `height` attributes replace it, each on its own axis.
   * They only space nodes apart: a view draws them at the size its style rules give.
   */
  nodeSize?: number
  /** Layout options of the engine underneath (elkjs), passed through unchecked. They may change with the engine. */
  advanced?: Record<string, unknown>
  /** Rejects with `AbortError` and leaves the graph as it was. */
  signal?: AbortSignal
}

/**
 * Writes `x`/`y` onto the nodes of `graph`, in layers following edge direction, over any they have, and a `route` onto
 * its edges: the points `[x, y]` of an orthogonal path from source to target that keeps clear of the nodes between,
 * in the coordinates of the nodes. A view draws an edge with a `route` along it. An edge that has none, such as a
 * self-loop, loses any it had.
 * Runs in a Web Worker where there is one. Nodes and edges added during the run get no position or route.
 */
export async function layoutHierarchical(graph: AbstractGraph, options: HierarchicalLayoutOptions = {}): Promise<void> {
  const { direction = 'down', layerSpacing = 50, nodeSpacing = 20, nodeSize = 10, advanced, signal } = options
  throwIfAborted(signal)
  // elkjs gets ids of ours, so no node id can collide with the root's.
  const ids = new Map(graph.nodes().map((node, i) => [node, `n${i}`]))
  const dimension = (node: string, name: 'width' | 'height') => {
    const value: unknown = graph.getNodeAttribute(node, name)
    return typeof value === 'number' && value > 0 && Number.isFinite(value) ? value : nodeSize
  }
  const sizes = new Map(graph.nodes().map((node) => [node, { width: dimension(node, 'width'), height: dimension(node, 'height') }]))
  const edgeIds = new Map(graph.edges().map((edge, i) => [`e${i}`, edge]))
  const { children = [], edges: routed = [] } = await runElk(
    {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction.toUpperCase(),
        'elk.layered.spacing.nodeNodeBetweenLayers': String(layerSpacing),
        'elk.spacing.nodeNode': String(nodeSpacing),
        ...(advanced as Record<string, string>),
      },
      children: [...ids].map(([node, id]) => ({ id, ...sizes.get(node)! })),
      edges: graph.edges().map((edge, i) => ({
        id: `e${i}`,
        sources: [ids.get(graph.source(edge))!],
        targets: [ids.get(graph.target(edge))!],
      })),
    },
    signal,
  )
  const placed = new Map(children.map((child) => [child.id, child]))
  // elkjs gives the same corner-origin, `y`-down coordinates for routes as for boxes.
  const flip = ({ x, y }: { x: number; y: number }): [number, number] => [x, -y]
  const routes = new Map<string, [number, number][]>()
  for (const { id, sections } of routed as ElkExtendedEdge[]) {
    const section = sections?.[0]
    if (section) routes.set(edgeIds.get(id)!, [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(flip))
  }
  graph.updateEachNodeAttributes((node, attributes) => {
    const box = placed.get(ids.get(node)!)
    if (box) {
      // elkjs gives top left corners with `y` growing downward; a view draws `y` upward.
      const { width, height } = sizes.get(node)!
      attributes.x = box.x! + width / 2
      attributes.y = -(box.y! + height / 2)
    }
    return attributes
  })
  graph.updateEachEdgeAttributes((edge, attributes) => {
    const route = routes.get(edge)
    // A loop has no line to follow from one node to another.
    if (route && graph.source(edge) !== graph.target(edge)) attributes.route = route
    else delete attributes.route
    return attributes
  })
}

// One worker per run, so aborting can end it.
async function runElk(input: ElkNode, signal?: AbortSignal): Promise<ElkNode> {
  let worker: Worker | undefined
  let onAbort: (() => void) | undefined
  try {
    return await new Promise<ElkNode>((resolve, reject) => {
      onAbort = () => reject(abortError())
      signal?.addEventListener('abort', onAbort)
      if (typeof Worker === 'undefined') {
        layoutInThread(input).then(resolve, reject)
        return
      }
      const elk = new Elk({
        workerFactory: () => {
          // Relative: a consumer's dev server may move this file, and rewrites only relative URLs to match.
          worker = new Worker(new URL('./elk-worker.js', import.meta.url), { type: 'module' })
          // A worker that fails to load never answers.
          worker.onerror = () => reject(new Error('The layout worker failed'))
          return worker
        },
      })
      elk.layout(input).then(resolve, reject)
    })
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    worker?.terminate()
  }
}

// Loaded on demand: it carries the whole engine, which a page gets through the worker instead.
async function layoutInThread(input: ElkNode): Promise<ElkNode> {
  const { default: bundled } = await import('elkjs/lib/elk.bundled.js')
  const InThreadElk = bundled as unknown as typeof bundled.default
  return new InThreadElk().layout(input)
}
