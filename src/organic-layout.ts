import fa2 from 'graphology-layout-forceatlas2'
import fa2Worker from 'graphology-layout-forceatlas2/worker.js'
import type { AbstractGraph, Attributes } from 'graphology-types'
import { abortError, throwIfAborted } from './abort.js'
import { prefersReducedMotion } from './reduced-motion.js'

// CommonJS package whose types say `export default`, which `nodenext` reads one level too deep.
const forceAtlas2 = fa2 as unknown as typeof fa2.default
const FA2Layout = fa2Worker as unknown as typeof fa2Worker.default

export interface OrganicLayoutOptions {
  /** The layout runs in a Web Worker where there is one. `false` forces the synchronous layout. */
  worker?: boolean
  /** Length of a worker run in milliseconds. Default 2,000. */
  duration?: number
  /** Length of a synchronous run. Default 100. */
  iterations?: number
  /** Seed for the start positions of nodes that have none. Default 1. */
  seed?: number
  /** ForceAtlas2 settings, passed through unchecked over the ones it infers from the graph's size. */
  advanced?: Record<string, unknown>
  /** Rejects with `AbortError`. Positions reached so far stay on the graph. */
  signal?: AbortSignal
}

/**
 * Writes `x`/`y` onto every node of `graph`, and drops the `route` of every edge. Nodes that already have positions start there.
 * If `prefers-reduced-motion: reduce` matches as the run starts, they are written once, at its end.
 */
export async function layoutOrganic(graph: AbstractGraph, options: OrganicLayoutOptions = {}): Promise<void> {
  throwIfAborted(options.signal)
  // A route follows the nodes as laid out by `layoutHierarchical`, so it is wrong once they move.
  graph.updateEachEdgeAttributes((_, attributes) => {
    delete attributes.route
    return attributes
  })
  if (!prefersReducedMotion()) return layoutInPlace(graph, options)

  // Laid out on a copy, so that a view of `graph` does not show the nodes moving.
  const copy = graph.copy()
  const apply = () => {
    // ponytail: nodes and edges added or removed during the run do not shape the layout, and an added node is only
    // placed. Mirror graph changes onto the copy if that shows.
    const place = placer(options.seed)
    graph.updateEachNodeAttributes((node, attributes) => {
      if (copy.hasNode(node)) {
        const { x, y } = copy.getNodeAttributes(node)
        Object.assign(attributes, { x, y })
      }
      return place(attributes)
    })
  }
  const { signal } = options
  // At once on an abort, so that nothing is written after `abort` returns.
  signal?.addEventListener('abort', apply)
  try {
    await layoutInPlace(copy, options)
  } finally {
    signal?.removeEventListener('abort', apply)
    if (!signal?.aborted) apply()
  }
}

async function layoutInPlace(graph: AbstractGraph, options: OrganicLayoutOptions): Promise<void> {
  const { worker = true, duration = 2000, iterations = 100, seed, advanced, signal } = options
  const place = placer(seed)
  graph.updateEachNodeAttributes((_, attributes) => place(attributes))
  const settings = { ...forceAtlas2.inferSettings(graph), ...advanced }
  // ForceAtlas2 needs `window` to start its worker, which a web worker does not have.
  if (worker && typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    return runInWorker(graph, place, settings, duration, signal)
  }

  // ponytail: a synchronous run blocks, so it can only be aborted before it starts.
  await null
  throwIfAborted(signal)
  forceAtlas2.assign(graph, { iterations, settings })
}

// The worker writes positions onto the graph as it goes, so a view can animate them.
async function runInWorker(
  graph: AbstractGraph,
  place: Place,
  settings: Record<string, unknown>,
  duration: number,
  signal?: AbortSignal,
): Promise<void> {
  // ForceAtlas2 takes in nodes added mid-run, and one without a position turns its neighbors' into NaN.
  const placeAdded = ({ key }: { key: string }) => graph.updateNodeAttributes(key, place)
  // The constructor throws on bad settings, so listen only once it has returned.
  const layout = new FA2Layout(graph, { settings })
  graph.on('nodeAdded', placeAdded)
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      onAbort = () => reject(abortError())
      signal?.addEventListener('abort', onAbort)
      timer = setTimeout(resolve, duration)
      layout.start()
    })
  } finally {
    clearTimeout(timer)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    layout.kill()
    graph.removeListener('nodeAdded', placeAdded)
  }
}

type Place = (attributes: Attributes) => Attributes

// ForceAtlas2 needs a start position on every node.
function placer(seed = 1): Place {
  const random = mulberry32(seed)
  return (attributes) => {
    const x = random()
    const y = random()
    if (!Number.isFinite(attributes.x)) attributes.x = x
    if (!Number.isFinite(attributes.y)) attributes.y = y
    return attributes
  }
}

function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
