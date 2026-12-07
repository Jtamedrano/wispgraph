import fa2 from 'graphology-layout-forceatlas2'
import fa2Worker from 'graphology-layout-forceatlas2/worker.js'
import type { AbstractGraph } from 'graphology-types'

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
  /** ForceAtlas2 settings, passed through unchecked. */
  advanced?: Record<string, unknown>
  /** Rejects with `AbortError`. Positions reached so far stay on the graph. */
  signal?: AbortSignal
}

/** Writes `x`/`y` onto every node of `graph`. Nodes that already have them start there. */
export async function layoutOrganic(graph: AbstractGraph, options: OrganicLayoutOptions = {}): Promise<void> {
  const { worker = true, duration = 2000, iterations = 100, seed = 1, advanced, signal } = options
  throwIfAborted(signal)
  seedPositions(graph, seed)
  const settings = { ...forceAtlas2.inferSettings(graph), ...advanced }
  if (worker && typeof Worker !== 'undefined') return runInWorker(graph, settings, duration, signal)

  // ponytail: a synchronous run blocks, so it can only be aborted before it starts.
  await null
  throwIfAborted(signal)
  forceAtlas2.assign(graph, { iterations, settings })
}

// The worker writes positions onto the graph as it goes, so a view can animate them.
async function runInWorker(
  graph: AbstractGraph,
  settings: Record<string, unknown>,
  duration: number,
  signal?: AbortSignal,
): Promise<void> {
  const layout = new FA2Layout(graph, { settings })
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
  }
}

// Not `signal.throwIfAborted()`: that throws the caller's reason, which need not be an `AbortError`.
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

function abortError(): DOMException {
  return new DOMException('Layout aborted', 'AbortError')
}

// ForceAtlas2 needs a start position on every node.
function seedPositions(graph: AbstractGraph, seed: number): void {
  const random = mulberry32(seed)
  graph.updateEachNodeAttributes((_, attributes) => {
    const x = random()
    const y = random()
    if (!Number.isFinite(attributes.x)) attributes.x = x
    if (!Number.isFinite(attributes.y)) attributes.y = y
    return attributes
  })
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
