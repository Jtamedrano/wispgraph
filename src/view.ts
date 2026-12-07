import type { AbstractGraph } from 'graphology-types'
import { defaultTheme, edgeLook, nodeLook, type StyleRule, type Theme } from './view-style.js'

export interface DrawnItem {
  id: string
  color: string
  /** A node's radius, or an edge's width, in pixels at the starting zoom. */
  size: number
}

export type DrawnEdge = DrawnItem

export interface DrawnNode extends DrawnItem {
  /** Pixels from the top left of the container. */
  x: number
  y: number
}

type OriginalEvent = MouseEvent | TouchEvent

export interface ViewEvents {
  nodeClick: { id: string; originalEvent: OriginalEvent }
  edgeClick: { id: string; originalEvent: OriginalEvent }
  /** `id` is the node under the pointer, or `null` once the pointer leaves it. */
  nodeHover: { id: string | null; originalEvent: OriginalEvent }
  edgeHover: { id: string | null; originalEvent: OriginalEvent }
  /** A click on empty space. Edges count as empty space while nothing listens for edge events. */
  stageClick: { originalEvent: OriginalEvent }
  selectionChange: { ids: string[] }
  cameraChange: { x: number; y: number; ratio: number; angle: number }
}

export interface View {
  /** Calls `handler` on each `name` event. Returns a function that unsubscribes it. */
  on<Name extends keyof ViewEvents>(name: Name, handler: (event: ViewEvents[Name]) => void): () => void
  /** The nodes as drawn. */
  getNodes(): DrawnNode[]
  /** The edges as drawn. */
  getEdges(): DrawnEdge[]
  /** Replaces the selection. Ids that are not nodes of the graph are ignored. */
  select(ids: string[]): void
  clearSelection(): void
  /** The ids of the selected nodes. */
  getSelection(): string[]
  /** Removes the view from the container and stops watching the graph. */
  destroy(): void
}

export interface ViewOptions {
  nodeStyle?: StyleRule
  edgeStyle?: StyleRule
  /** Colors for dimmed, hovered, and selected items, which are drawn over the style rules. */
  theme?: Partial<Theme>
}

/**
 * Draws `graph` into `container`, which must have a width and a height, and redraws as the graph changes.
 * A double click is two clicks, and does not zoom.
 * Async because Sigma is loaded on first use: it cannot be imported outside a browser.
 */
export async function mount(container: HTMLElement, graph: AbstractGraph, options: ViewOptions = {}): Promise<View> {
  const { nodeStyle, edgeStyle } = options
  const theme = { ...defaultTheme, ...options.theme }
  const { Sigma } = await import('sigma')
  const sigma = new Sigma(graph, container, {
    // Sigma's default reads sizes in graph units, so their look would change with a layout's scale.
    // Sigma's 1.7px floor on edge width would draw light edge weights all alike.
    settings: { itemSizesReference: 'screen', minEdgeThickness: 0.5 },
    // Sigma tracks hover and selection (`isHighlighted`) itself; dimming is ours.
    customNodeState: { isDimmed: false },
    customEdgeState: { isDimmed: false },
    nodeReducer: (_, data, attributes, state) => ({
      // Sigma throws on a node without a position; stack those at the origin until a layout places them.
      x: data.x ?? 0,
      y: data.y ?? 0,
      ...nodeLook(nodeStyle?.(attributes), state, theme),
    }),
    edgeReducer: (_, __, attributes, state) => edgeLook(edgeStyle?.(attributes), state, theme),
  })

  const listeners = new Map<keyof ViewEvents, Set<(event: any) => void>>()
  const emit = <Name extends keyof ViewEvents>(name: Name, event: ViewEvents[Name]) => {
    // A copy, so that a handler which subscribes another does not have it called for this event.
    for (const listener of [...(listeners.get(name) ?? [])]) listener(event)
  }

  // Sigma pays to hit-test edges, so it does only while something listens.
  let destroyed = false
  const syncEdgeEvents = () => {
    const wanted = !!(listeners.get('edgeClick')?.size || listeners.get('edgeHover')?.size)
    if (!destroyed && wanted !== sigma.getSetting('enableEdgeEvents')) sigma.setSetting('enableEdgeEvents', wanted)
  }

  let selection = new Set<string>()
  const select = (ids: string[]) => {
    if (destroyed) return
    const next = new Set(ids.filter((id) => graph.hasNode(id)))
    const added = [...next].filter((id) => !selection.has(id))
    const removed = [...selection].filter((id) => !next.has(id))
    if (!added.length && !removed.length) return
    selection = next
    sigma.setNodesState(added, { isHighlighted: true })
    sigma.setNodesState(
      removed.filter((id) => graph.hasNode(id)),
      { isHighlighted: false },
    )
    emit('selectionChange', { ids: [...next] })
  }

  // Sigma reports a click, or even a pan, that soon follows another only as a double click, and zooms.
  // So a double click counts as a click unless it was a pan, and never zooms.
  const mouse = sigma.getMouseCaptor()
  const wasClick = ({ preventSigmaDefault }: { preventSigmaDefault(): void }) => {
    preventSigmaDefault()
    return mouse.draggedEvents < sigma.getSetting('draggedEventsTolerance')
  }
  for (const verb of ['click', 'doubleClick'] as const) {
    sigma.on(`${verb}Node`, (payload) => {
      if (!wasClick(payload)) return
      const { node, event } = payload
      const { shiftKey, metaKey } = event.original
      if (!shiftKey && !metaKey) select([node])
      else if (selection.has(node)) select([...selection].filter((id) => id !== node))
      else select([...selection, node])
      emit('nodeClick', { id: node, originalEvent: event.original })
    })
    sigma.on(`${verb}Edge`, (payload) => {
      if (wasClick(payload)) emit('edgeClick', { id: payload.edge, originalEvent: payload.event.original })
    })
    sigma.on(`${verb}Stage`, (payload) => {
      if (!wasClick(payload)) return
      select([])
      emit('stageClick', { originalEvent: payload.event.original })
    })
  }

  // Sigma hovers one item at a time, and forgets it without reporting a leave if it is removed from the graph.
  let hovered: { name: 'nodeHover' | 'edgeHover'; id: string; originalEvent: OriginalEvent } | undefined
  const hover = (name: 'nodeHover' | 'edgeHover', id: string | null, originalEvent: OriginalEvent) => {
    hovered = id === null ? undefined : { name, id, originalEvent }
    emit(name, { id, originalEvent })
  }
  sigma.on('enterNode', ({ node, event }) => hover('nodeHover', node, event.original))
  sigma.on('leaveNode', ({ event }) => hover('nodeHover', null, event.original))
  sigma.on('enterEdge', ({ edge, event }) => hover('edgeHover', edge, event.original))
  sigma.on('leaveEdge', ({ event }) => hover('edgeHover', null, event.original))

  const forgetRemoved = () => {
    select([...selection]) // which keeps only nodes still in the graph
    if (!hovered) return
    const { name, id, originalEvent } = hovered
    if (!(name === 'nodeHover' ? graph.hasNode(id) : graph.hasEdge(id))) hover(name, null, originalEvent)
  }
  const removals = ['nodeDropped', 'edgeDropped', 'cleared', 'edgesCleared'] as const
  for (const removal of removals) graph.on(removal, forgetRemoved)
  sigma.getCamera().on('updated', ({ x, y, ratio, angle }) => emit('cameraChange', { x, y, ratio, angle }))

  return {
    on(name, handler) {
      // Wrapped, so that subscribing one handler twice makes two subscriptions.
      const listener = (event: any) => handler(event)
      const set = listeners.get(name) ?? new Set()
      listeners.set(name, set.add(listener))
      syncEdgeEvents()
      return () => {
        set.delete(listener)
        syncEdgeEvents()
      }
    },
    select,
    clearSelection: () => select([]),
    getSelection: () => [...selection],
    getNodes: () =>
      graph.nodes().flatMap((id) => {
        const drawn = sigma.getNodeDisplayData(id)
        if (!drawn) return []
        const { color, size } = drawn
        return [{ id, ...sigma.framedGraphToViewport(drawn), color, size }]
      }),
    getEdges: () =>
      graph.edges().flatMap((id) => {
        const drawn = sigma.getEdgeDisplayData(id)
        return drawn ? [{ id, color: drawn.color, size: drawn.size }] : []
      }),
    destroy: () => {
      destroyed = true
      for (const removal of removals) graph.off(removal, forgetRemoved)
      sigma.kill()
    },
  }
}
