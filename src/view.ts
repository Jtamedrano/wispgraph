import type { AbstractGraph } from 'graphology-types'
import { nodeDimension } from './graph-data.js'
import { neighborhood, type NodePredicate } from './graph-queries.js'
import { prefersReducedMotion } from './reduced-motion.js'
import { routePath, routeVariables } from './route.js'
import {
  dashLengths,
  defaultTheme,
  edgeLook,
  fitLabel,
  labelOpacity,
  nodeLook,
  nodeTemplates as builtInTemplates,
  templateLook,
  mixRgba,
  type NodeTemplates,
  type StyleRule,
  type Theme,
} from './view-style.js'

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

type FilterMode = 'dim' | 'hide'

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
  /**
   * Dims (the default) or hides the nodes `predicate` rejects, and their edges. Replaces any earlier filter.
   * Hidden nodes leave the selection.
   */
  filter(predicate: NodePredicate, options?: { mode?: FilterMode }): void
  clearFilter(): void
  /**
   * Dims everything outside the neighborhood of `id` and moves the camera to fit it.
   * Does nothing if `id` is hidden or not a node.
   */
  focusNeighborhood(id: string, options?: { depth?: number }): void
  /** Ends the focus, as does removing or hiding the focused node. The camera stays where it is. */
  clearFocus(): void
  /** Removes the view from the container and stops watching the graph. */
  destroy(): void
}

export interface ViewOptions {
  nodeStyle?: StyleRule
  edgeStyle?: StyleRule
  /**
   * How nodes are drawn, by name. A node style rule's `template` picks one, and a node that names none gets `default`.
   * Added to the built-in templates `default`, a dot with its label below as in Obsidian, and `box`, the label in a box;
   * a template of the same name replaces a built-in.
   */
  nodeTemplates?: NodeTemplates
  /** Colors for dimmed, hovered, and selected items, which are drawn over the style rules, and the background boxes are filled to match. */
  theme?: Partial<Theme>
  /** What screen readers call the view. Default "Graph". */
  label?: string
}

// How far each arrow key moves the view, in pixels.
const pans: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-50, 0],
  ArrowRight: [50, 0],
  ArrowUp: [0, -50],
  ArrowDown: [0, 50],
}
const ZOOM_STEP = 1.5
// A dash this long, in pixels, outlasts any edge on screen, so the edge is solid.
const SOLID_DASH = 1e6
// How long a hovered node takes to change color, in milliseconds.
const HOVER_FADE = 150

/**
 * Draws `graph` into `container`, which must have a width and a height, and redraws as the graph changes.
 * A double click is two clicks, and does not zoom.
 * The container is made focusable: while it has keyboard focus, arrow keys pan, `+` and `-` zoom, `0` resets the
 * camera, and `Escape` ends the neighborhood focus and then clears the selection.
 * Async because Sigma is loaded on first use: it cannot be imported outside a browser.
 */
export async function mount(container: HTMLElement, graph: AbstractGraph, options: ViewOptions = {}): Promise<View> {
  const { nodeStyle, edgeStyle, label = 'Graph' } = options
  const theme = { ...defaultTheme, ...options.theme }
  const templates = { ...builtInTemplates, ...options.nodeTemplates }
  const { Sigma } = await import('sigma')
  const { layerDashed, layerFill, pathLine, pathLoop, sdfCircle, sdfRectangle } = await import('sigma/rendering')
  const { colorToArray } = await import('sigma/utils')

  let filtering: { predicate: NodePredicate; mode: FilterMode } | undefined
  const rejects = (id: string) => !!filtering && !filtering.predicate(graph.getNodeAttributes(id), id)
  const isHidden = (id: string) => filtering?.mode === 'hide' && rejects(id)
  const isShown = (id: string) => graph.hasNode(id) && !isHidden(id)
  const isEdgeHidden = (id: string) => graph.extremities(id).some(isHidden)
  let focus: { id: string; depth: number } | undefined
  let inFocus: Set<string> | undefined
  const isDimmed = (id: string) => (filtering?.mode === 'dim' && rejects(id)) || (!!inFocus && !inFocus.has(id))
  const visibility = (hidden: boolean) => (hidden ? ('hidden' as const) : ('visible' as const))
  // How far each node is toward its hover color, 0 to 1, while it fades in or out. Sigma's own hover state snaps.
  // How opaque the labels of ordinary nodes are, which follows the camera's zoom.
  let labelFade = labelOpacity(1)
  const hoverFade = new Map<string, { amount: number; target: 0 | 1 }>()
  // The nodes drawn as rectangles of their size in the graph, which are redrawn as the camera moves.
  const rectangles = new Set<string>()
  // The pixels per graph unit they were last sized at.
  let rectangleScale = 0
  // Sigma runs the reducer while it is built, before it can say how big a graph unit is on screen.
  let built: InstanceType<typeof Sigma> | undefined
  // Measures labels, to fit them in their rectangles.
  const measurer = document.createElement('canvas').getContext('2d')!
  const sigma = new Sigma(graph, container, {
    primitives: {
      // Sigma draws a node's label just above its own layer, so a raised (hovered or selected) node would cover the labels of the rest.
      // Every label goes in a layer of its own, over all the nodes.
      depthLayers: ['edges', 'topEdges', 'nodes', 'topNodes', 'labels'],
      // Sigma's default, a dot, and a rectangle, which a node with a `width` and a `height` may be drawn as.
      nodes: { shapes: [sdfCircle(), sdfRectangle()], layers: [layerFill()] },
      edges: {
        // Sigma's own two, which setting `paths` replaces: an edge goes along the first unless its reducer names another,
        // and a self-loop along `loop`.
        paths: [pathLine(), pathLoop(), routePath],
        variables: { dashSize: { type: 'number', default: SOLID_DASH }, gapSize: { type: 'number', default: 1 } },
        // The one layer draws every edge: a solid edge is one dash longer than any screen, and the pattern starts at
        // the source so its gap is never reached.
        layers: [
          layerDashed({
            align: 0,
            dashSize: { attribute: 'dashSize', mode: 'pixels' },
            gapSize: { attribute: 'gapSize', mode: 'pixels' },
          }),
        ],
      },
    },
    // Sigma's default reads sizes in graph units, so their look would change with a layout's scale.
    // Sigma's 1.7px floor on edge width would draw light edge weights all alike.
    settings: { itemSizesReference: 'screen', minEdgeThickness: 0.5 },
    // Sigma tracks hover and selection (`isHighlighted`) itself; dimming is ours.
    nodeReducer: (id, data, attributes, state) => {
      const { template, ...style } = nodeStyle?.(attributes) ?? {}
      const itemState = { ...state, isDimmed: isDimmed(id) }
      const look = nodeLook(style, itemState, theme)
      const fade = hoverFade.get(id)
      if (!state.isHighlighted && (fade || state.isHovered)) {
        // Selection keeps its color. Otherwise blend from the color the node has when not hovered.
        const resting = nodeLook(style, { ...itemState, isHovered: false }, theme).color ?? data.color
        const amount = fade?.amount ?? 0
        look.color =
          amount === 0 ? resting : amount === 1 ? theme.highlightColor : mixRgba(colorToArray(resting), colorToArray(theme.highlightColor), amount)
      }
      const width = nodeDimension(attributes.width)
      const height = nodeDimension(attributes.height)
      const sized = width && height ? { width, height } : {}
      const drawn = {
        // Sigma throws on a node without a position; stack those at the origin until a layout places them.
        x: data.x ?? 0,
        y: data.y ?? 0,
        // Under the look, so that hover, selection, and dimming win.
        ...templateLook(templates, template, { color: look.color ?? data.color, backgroundColor: theme.backgroundColor, ...sized }),
        ...look,
        labelDepth: 'labels',
        visibility: visibility(isHidden(id)),
      }
      if (drawn.shape === 'rectangle' && width && height) {
        rectangles.add(id)
        // Sigma draws a node `size` pixels across at the starting zoom and grows it with only the square root of the zoom.
        // So the size is set afresh as the camera moves, to keep the rectangle its size in the graph. Sigma updates its
        // pixels per graph unit as the camera moves, before our listener redraws.
        if (built) {
          const scale = built.getGraphToViewportRatio()
          rectangleScale = scale
          const labelSize = drawn.labelSize ?? 12 // Sigma's default
          const label = fitLabel(data.label ?? '', { width: width * scale, height: height * scale }, labelSize, (text) => {
            measurer.font = `${labelSize}px ${drawn.labelFont ?? 'sans-serif'}`
            return measurer.measureText(text).width
          })
          Object.assign(drawn, {
            // Half the longer side, and the rectangle's shape from that.
            size: ((Math.max(width, height) / 2) * scale) / built.scaleSize(),
            aspectRatio: width / height,
            ...(label === undefined ? { labelVisibility: 'hidden' } : { label }),
          })
        }
      } else rectangles.delete(id)
      // Sigma shows or hides a label at once, by node size and room. So a label that is not otherwise shown is always
      // drawn, and fades with zoom.
      if (drawn.labelVisibility) return drawn
      if (!labelFade) return { ...drawn, labelVisibility: 'hidden' as const }
      const [red, green, blue] = colorToArray(data.labelColor)
      return { ...drawn, labelVisibility: 'visible' as const, labelColor: mixRgba([red, green, blue, 0], colorToArray(data.labelColor), labelFade) }
    },
    edgeReducer: (id, _, attributes, state) => {
      const isDimmedEdge = graph.extremities(id).some(isDimmed)
      const { dash, ...look } = edgeLook(edgeStyle?.(attributes), { ...state, isDimmed: isDimmedEdge }, theme)
      const lengths = dashLengths(dash)
      // An edge with a `route`, as `layoutHierarchical` writes, is drawn along it.
      const [from, to] = graph.extremities(id).map((node): [number, number] => [graph.getNodeAttribute(node, 'x') ?? 0, graph.getNodeAttribute(node, 'y') ?? 0])
      const route = routeVariables(attributes.route, from, to)
      return {
        ...look,
        ...(route && { path: 'route', ...route }),
        ...(lengths && { dashSize: lengths.dash, gapSize: lengths.gap }),
        visibility: visibility(isEdgeHidden(id)),
      }
    },
  })

  // Sigma assumes a reducer may read graph-wide state, so it would rerun ours over every node and edge as each pan or
  // zoom starts and ends: about 90ms a time on 10,000 nodes. Ours read only an item's own state, and `redraw` does the rest.
  // ponytail: sets private fields, as Sigma has no option for this. Should an upgrade rename them, the view is only
  // slow again, and the "do not restyle" test fails.
  const { internals, edgeStyleAnalysis } = sigma as unknown as {
    internals?: { nodeStyleAnalysis?: { dependency: string } }
    edgeStyleAnalysis?: { dependency: string }
  }
  for (const analysis of [internals?.nodeStyleAnalysis, edgeStyleAnalysis]) {
    if (analysis) analysis.dependency = 'item-state'
  }
  built = sigma
  // Not a partial refresh, which throws for nodes not yet drawn.
  if (rectangles.size) sigma.refresh()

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

  // `application`, so that screen readers pass the keys through: NVDA keeps arrows for itself on a `group`.
  const containerAttributes = { tabindex: '0', role: 'application', 'aria-roledescription': 'graph', 'aria-label': label }
  const attributesBefore = Object.keys(containerAttributes).map((name) => [name, container.getAttribute(name)] as const)
  for (const [name, value] of Object.entries(containerAttributes)) container.setAttribute(name, value)
  // Read out by screen readers, not seen. Sigma's `kill` removes it with the canvases.
  const announcer = container.appendChild(document.createElement('div'))
  announcer.setAttribute('aria-live', 'polite')
  announcer.style.cssText =
    'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap'
  const say = (message: string) => {
    // A screen reader may skip a message identical to the last one.
    announcer.textContent = message === announcer.textContent ? `${message}\u00a0` : message
  }
  const announce = (ids: string[]) => {
    if (ids.length > 1) say(`${ids.length} nodes selected`)
    else if (ids.length) say(`Selected: ${graph.getNodeAttribute(ids[0], 'label') || ids[0]}`)
    else say('Selection cleared')
  }

  let selection = new Set<string>()
  const select = (ids: string[]) => {
    if (destroyed) return
    const next = new Set(ids.filter(isShown))
    const added = [...next].filter((id) => !selection.has(id))
    const removed = [...selection].filter((id) => !next.has(id))
    if (!added.length && !removed.length) return
    selection = next
    sigma.setNodesState(added, { isHighlighted: true })
    sigma.setNodesState(
      removed.filter((id) => graph.hasNode(id)),
      { isHighlighted: false },
    )
    announce([...next]) // before the handlers, which may change the selection again
    emit('selectionChange', { ids: [...next] })
  }

  // After a change to the filter, the focus, or the graph.
  const redraw = () => {
    if (destroyed) return
    if (focus && !isShown(focus.id)) focus = undefined
    inFocus = focus && new Set(neighborhood(graph, focus.id, focus.depth, (id) => !isHidden(id)).nodes)
    sigma.refresh()
    forgetGone()
  }

  const cameraAnimation = () => (prefersReducedMotion() ? { duration: 0 } : {})

  const clearFocus = () => {
    focus = undefined
    redraw()
  }

  const fitCamera = (ids: Set<string>) => {
    const points = [...ids].map((id) => sigma.framedGraphToViewport(sigma.getNodeDisplayData(id)!))
    const xs = points.map(({ x }) => x)
    const ys = points.map(({ y }) => y)
    // ponytail: a loop would be needed past ~100k nodes, where spreading overflows the stack.
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const { width, height } = sigma.getDimensions()
    const margin = Math.min(40, width / 4, height / 4)
    const scale = Math.max((right - left) / (width - 2 * margin), (bottom - top) / (height - 2 * margin))
    const camera = sigma.getCamera()
    camera.animate({
      ...sigma.viewportToFramedGraph({ x: (left + right) / 2, y: (top + bottom) / 2 }),
      // A lone node has no size to fit, so it gets ten times the starting zoom. A tight cluster stops at a hundred.
      ratio: scale ? Math.max(camera.ratio * scale, 0.01) : 0.1,
    }, cameraAnimation())
  }

  // Arrow and zoom keys move at once, so a held key does not lag. `animate` rather than `setState`, to stop any animation under way.
  const jump = (state: Partial<ViewEvents['cameraChange']>) => sigma.getCamera().animate(state, { duration: 0 })
  const pan = ([dx, dy]: [number, number]) => {
    const { width, height } = sigma.getDimensions()
    const cameraState = sigma.getCamera().getState() // Sigma's own matrix lags until the next frame
    jump(sigma.viewportToFramedGraph({ x: width / 2 + dx, y: height / 2 + dy }, { cameraState }))
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // Not keys typed into something of the app's inside the container, and not browser shortcuts.
    if (event.target !== container || event.ctrlKey || event.metaKey || event.altKey) return
    const { key } = event
    const camera = sigma.getCamera()
    if (key in pans) pan(pans[key])
    else if (key === '+') jump({ ratio: camera.ratio / ZOOM_STEP })
    else if (key === '-') jump({ ratio: camera.ratio * ZOOM_STEP })
    else if (key === '0') camera.reset(cameraAnimation())
    else if (key === 'Escape' && focus) clearFocus()
    else if (key === 'Escape' && selection.size) select([])
    else return
    event.preventDefault()
  }
  container.addEventListener('keydown', onKeyDown)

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
  // Moves a node's hover color toward `target`. Redraws only the nodes fading, a frame at a time.
  let fadeFrame = 0
  let fadeLast = 0
  const redrawNodes = (nodes: string[]) => {
    // A hidden node is not drawn, and Sigma cannot repaint it.
    const present = nodes.filter(isShown)
    if (!present.length) return
    try {
      sigma.refresh({ partialGraph: { nodes: present }, skipIndexation: true })
    } catch {
      // ponytail: Sigma throws for a node not yet drawn, as before the first frame. A full refresh is slow but rare.
      sigma.refresh()
    }
  }
  const fadeTick = (now: number) => {
    fadeFrame = 0
    if (destroyed) return
    const step = (now - fadeLast) / HOVER_FADE
    fadeLast = now
    const moving: string[] = []
    for (const [id, fade] of hoverFade) {
      if (!isShown(id)) hoverFade.delete(id)
      if (fade.amount === fade.target) continue
      fade.amount = Math.min(1, Math.max(0, fade.amount + (fade.target ? step : -step)))
      moving.push(id)
      if (fade.amount === 0) hoverFade.delete(id)
    }
    redrawNodes(moving)
    if ([...hoverFade.values()].some(({ amount, target }) => amount !== target)) fadeFrame = requestAnimationFrame(fadeTick)
  }
  const fadeNode = (id: string, target: 0 | 1) => {
    if (destroyed) return
    if (prefersReducedMotion()) {
      if (target) hoverFade.set(id, { amount: 1, target })
      else hoverFade.delete(id)
      redrawNodes([id])
      return
    }
    hoverFade.set(id, { amount: hoverFade.get(id)?.amount ?? 0, target })
    if (!fadeFrame) {
      fadeLast = performance.now()
      fadeFrame = requestAnimationFrame(fadeTick)
    }
  }
  sigma.on('enterNode', ({ node, event }) => {
    fadeNode(node, 1)
    hover('nodeHover', node, event.original)
  })
  // Sigma may report a leave for an item whose leave `forgetGone` already reported.
  const leave = (name: 'nodeHover' | 'edgeHover', originalEvent: OriginalEvent) => {
    if (hovered?.name === name) hover(name, null, originalEvent)
  }
  sigma.on('leaveNode', ({ node, event }) => {
    fadeNode(node, 0)
    leave('nodeHover', event.original)
  })
  sigma.on('enterEdge', ({ edge, event }) => hover('edgeHover', edge, event.original))
  sigma.on('leaveEdge', ({ event }) => leave('edgeHover', event.original))

  // Drops what was removed or hidden from the selection and the hover.
  const forgetGone = () => {
    select([...selection]) // which keeps only nodes still in the graph and not hidden
    if (!hovered) return
    const { name, id, originalEvent } = hovered
    const stillShown = name === 'nodeHover' ? isShown(id) : graph.hasEdge(id) && !isEdgeHidden(id)
    if (!stillShown) hover(name, null, originalEvent)
  }
  const removals = ['nodeDropped', 'edgeDropped', 'cleared', 'edgesCleared'] as const
  for (const removal of removals) graph.on(removal, forgetGone)

  // A change can move the neighborhood, or change what the filter says about a node and so about its edges.
  // Once for a burst of changes.
  // ponytail: redraws everything, on each frame of a layout too; narrow it if a big filtered graph stutters.
  let pending = false
  const scheduleRedraw = () => {
    if (pending || !(filtering || focus)) return
    pending = true
    queueMicrotask(() => {
      pending = false
      redraw()
    })
  }
  const changes = [...removals, 'nodeAdded', 'edgeAdded', 'nodeAttributesUpdated', 'eachNodeAttributesUpdated'] as const
  for (const change of changes) graph.on(change, scheduleRedraw)
  // A route is stored in the graph's coordinates and drawn relative to its edge's two nodes, so it is redrawn as they move.
  // Sigma redraws an edge for a change to its own attributes, not to its nodes'.
  // ponytail: finds the routed edges with a scan of all edges, once per burst of changes. Index them if that shows.
  let routedPending = false
  const redrawRouted = () => {
    if (routedPending) return
    routedPending = true
    queueMicrotask(() => {
      routedPending = false
      if (destroyed) return
      const edges = graph.filterEdges((_, attributes) => attributes.route !== undefined)
      if (edges.length) sigma.refresh({ partialGraph: { edges }, skipIndexation: true })
    })
  }
  const moves = ['nodeAttributesUpdated', 'eachNodeAttributesUpdated'] as const
  for (const move of moves) graph.on(move, redrawRouted)
  const redrawRectangles = () => {
    for (const id of rectangles) if (!graph.hasNode(id)) rectangles.delete(id)
    if (rectangles.size) redrawNodes([...rectangles])
  }
  // A layout that spreads the graph, or a resize, changes the scale without a camera move, and Sigma learns the new
  // scale only as it draws. So the rectangles are resized after a frame drawn at a scale they were not sized at.
  sigma.on('afterRender', () => {
    if (rectangles.size && Math.abs(sigma.getGraphToViewportRatio() - rectangleScale) > 1e-6 * rectangleScale) redrawRectangles()
  })
  sigma.getCamera().on('updated', ({ x, y, ratio, angle }) => {
    // Redraws the nodes only as the labels move a tenth.
    const opacity = labelOpacity(ratio)
    if (opacity !== labelFade) {
      labelFade = opacity
      redrawNodes(graph.nodes())
    } else {
      // ponytail: redraws every rectangle on each frame of a zoom or pan; fine for hundreds, skip pans if thousands stutter.
      redrawRectangles()
    }
    emit('cameraChange', { x, y, ratio, angle })
  })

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
    filter(predicate, { mode = 'dim' } = {}) {
      filtering = { predicate, mode }
      redraw()
    },
    clearFilter() {
      filtering = undefined
      redraw()
    },
    focusNeighborhood(id, { depth = 1 } = {}) {
      if (destroyed || !isShown(id)) return
      focus = { id, depth }
      redraw()
      // `redraw` emits events, whose handlers may have ended the focus or the view.
      if (inFocus && !destroyed) fitCamera(inFocus)
    },
    clearFocus,
    getNodes: () =>
      graph.nodes().flatMap((id) => {
        const drawn = sigma.getNodeDisplayData(id)
        if (!drawn || drawn.visibility === 'hidden') return []
        const { color, size } = drawn
        return [{ id, ...sigma.framedGraphToViewport(drawn), color, size }]
      }),
    getEdges: () =>
      graph.edges().flatMap((id) => {
        const drawn = sigma.getEdgeDisplayData(id)
        return drawn && drawn.visibility !== 'hidden' ? [{ id, color: drawn.color, size: drawn.size }] : []
      }),
    destroy: () => {
      if (destroyed) return // the container may hold a newer view by now
      destroyed = true
      cancelAnimationFrame(fadeFrame)
      container.removeEventListener('keydown', onKeyDown)
      for (const [name, value] of attributesBefore) {
        if (value === null) container.removeAttribute(name)
        else container.setAttribute(name, value)
      }
      for (const removal of removals) graph.off(removal, forgetGone)
      for (const change of changes) graph.off(change, scheduleRedraw)
      for (const move of moves) graph.off(move, redrawRouted)
      sigma.kill()
    },
  }
}
