import type { AbstractGraph, Attributes } from 'graphology-types'
import { defaultTheme, edgeLook, nodeLook, type Style, type Theme } from './view-style.js'

export interface DrawnEdge {
  id: string
  color: string
  /** A node's radius, or an edge's width, in pixels at the starting zoom. */
  size: number
}

export interface DrawnNode extends DrawnEdge {
  /** Pixels from the top left of the container. */
  x: number
  y: number
}

export interface View {
  /** The nodes as drawn. */
  getNodes(): DrawnNode[]
  /** The edges as drawn. */
  getEdges(): DrawnEdge[]
  /** Removes the view from the container and stops watching the graph. */
  destroy(): void
}

export interface ViewOptions {
  /** Style rule for nodes, given a node's attributes (`kind` included). */
  nodeStyle?: (attributes: Attributes) => Style
  /** Style rule for edges, given an edge's attributes (`kind` included). */
  edgeStyle?: (attributes: Attributes) => Style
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
    settings: { itemSizesReference: 'screen' },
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
  return {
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
    destroy: () => sigma.kill(),
  }
}
