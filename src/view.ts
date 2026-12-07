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

export interface ViewEvents {
  nodeClick: { id: string; originalEvent: MouseEvent | TouchEvent }
  edgeClick: { id: string; originalEvent: MouseEvent | TouchEvent }
  /** `id` is the node under the pointer, or `null` once the pointer leaves it. */
  nodeHover: { id: string | null; originalEvent: MouseEvent | TouchEvent }
  edgeHover: { id: string | null; originalEvent: MouseEvent | TouchEvent }
  /** A click on empty space. Edges count as empty space while nothing listens for edge events. */
  stageClick: { originalEvent: MouseEvent | TouchEvent }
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

  const dropRemoved = () => select([...selection])
  graph.on('nodeDropped', dropRemoved)
  graph.on('cleared', dropRemoved)

  // Sigma reports any click within 300ms of another, however far away, only as a double click, and zooms.
  // So both count as clicks, and neither zooms.
  for (const verb of ['click', 'doubleClick'] as const) {
    sigma.on(`${verb}Node`, ({ node, event, preventSigmaDefault }) => {
      preventSigmaDefault()
      const { shiftKey, metaKey } = event.original
      if (!shiftKey && !metaKey) select([node])
      else if (selection.has(node)) select([...selection].filter((id) => id !== node))
      else select([...selection, node])
      emit('nodeClick', { id: node, originalEvent: event.original })
    })
    sigma.on(`${verb}Edge`, ({ edge, event, preventSigmaDefault }) => {
      preventSigmaDefault()
      emit('edgeClick', { id: edge, originalEvent: event.original })
    })
    sigma.on(`${verb}Stage`, ({ event, preventSigmaDefault }) => {
      preventSigmaDefault()
      select([])
      emit('stageClick', { originalEvent: event.original })
    })
  }
  sigma.on('enterNode', ({ node, event }) => emit('nodeHover', { id: node, originalEvent: event.original }))
  sigma.on('leaveNode', ({ event }) => emit('nodeHover', { id: null, originalEvent: event.original }))
  sigma.on('enterEdge', ({ edge, event }) => emit('edgeHover', { id: edge, originalEvent: event.original }))
  sigma.on('leaveEdge', ({ event }) => emit('edgeHover', { id: null, originalEvent: event.original }))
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
      graph.off('nodeDropped', dropRemoved)
      graph.off('cleared', dropRemoved)
      sigma.kill()
    },
  }
}
