import { afterEach, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { layoutOrganic, mount, toGraph, type View, type ViewEvents, type ViewOptions } from './index.js'

const fixture = () =>
  toGraph({
    version: 1,
    nodes: [
      { id: 'a', kind: 'file', metadata: { x: 0, y: 0 } },
      { id: 'b', metadata: { x: 10, y: 0 } },
      { id: 'c', metadata: { x: 5, y: 8 } },
    ],
    edges: [
      { id: 'ab', source: 'a', target: 'b', metadata: { weight: 6 } },
      { id: 'bc', source: 'b', target: 'c' },
    ],
  })

const views: View[] = []

async function mounted(graph = fixture(), options?: ViewOptions) {
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 300px'
  const view = await mount(container, graph, options)
  views.push(view)
  return { container, view }
}

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy())
  document.body.replaceChildren()
})

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

// WebGL clears its buffer once a frame is shown, so read it right after the view draws in the same frame.
async function snapshot(container: HTMLElement): Promise<CanvasRenderingContext2D> {
  await frame()
  const copy = document.createElement('canvas')
  copy.width = container.clientWidth
  copy.height = container.clientHeight
  const context = copy.getContext('2d')!
  for (const canvas of container.querySelectorAll('canvas')) {
    if (canvas.width && canvas.height) context.drawImage(canvas, 0, 0, copy.width, copy.height)
  }
  return context
}

// Coordinates are CSS pixels from the top left of the container.
const alphaAt = (context: CanvasRenderingContext2D, { x, y }: { x: number; y: number }) =>
  context.getImageData(Math.round(x), Math.round(y), 1, 1).data[3]

test('mount renders the graph', async () => {
  const graph = fixture()
  const { container, view } = await mounted(graph)

  const nodes = view.getNodes()
  expect(nodes.map((node) => node.id)).toEqual(['a', 'b', 'c'])
  for (const { x, y } of nodes) {
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(400)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(300)
  }

  graph.setNodeAttribute('a', 'color', '#ff0000') // asks for a fresh frame
  // Painted where the nodes are, and only there: sizes are pixels, not graph units.
  const painted = await snapshot(container)
  const points = [...view.getNodes(), { x: 2, y: 2 }, { x: 100, y: 100 }]
  expect(points.map((point) => alphaAt(painted, point) > 250)).toEqual([true, true, true, false, false])
})

test('a view redraws while organic layout runs in its worker', async () => {
  const graph = toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [{ id: 'ab', source: 'a', target: 'b' }],
  })
  const { container, view } = await mounted(graph) // no positions yet

  let running = true
  // The default duration: with software WebGL the worker's first positions can take half a second.
  const layout = layoutOrganic(graph).finally(() => (running = false))
  const positions = new Set<string>()
  const paintings = new Set<string>()
  while (running) {
    await new Promise((resolve) => setTimeout(resolve)) // lets the view ask for its frame before the snapshot does
    const painted = await snapshot(container)
    if (!running) break
    positions.add(JSON.stringify(view.getNodes()))
    paintings.add(painted.canvas.toDataURL())
  }
  await layout

  expect(positions.size).toBeGreaterThan(2)
  expect(paintings.size).toBeGreaterThan(2)
})

test('style rules set color and size by kind or attribute', async () => {
  const { view } = await mounted(fixture(), {
    nodeStyle: ({ kind }) => (kind === 'file' ? { color: '#00ff00', size: 20 } : {}),
    edgeStyle: ({ weight }) => ({ size: weight, color: weight > 5 ? '#ff0000' : undefined }),
  })

  const [a, b] = view.getNodes()
  expect(a).toMatchObject({ color: '#00ff00', size: 20 })
  expect(b).toMatchObject({ color: '#666', size: 10 })
  // A rule that returns nothing for a value, as for an edge with no weight, keeps the default.
  expect(view.getEdges()).toEqual([
    { id: 'ab', color: '#ff0000', size: 6 },
    { id: 'bc', color: '#ccc', size: 1 },
  ])
})

test('light edge weights are still drawn at different widths', async () => {
  const inkAcrossEdge = async (size: number) => {
    const graph = fixture()
    const { container, view } = await mounted(graph, { edgeStyle: () => ({ size }) })
    const [a, b] = view.getNodes()
    graph.setNodeAttribute('a', 'color', '#ff0000') // asks for a fresh frame
    const painted = await snapshot(container)
    // A column of pixels across the middle of the level edge from a to b.
    const column = Array.from({ length: 21 }, (_, i) => alphaAt(painted, { x: (a.x + b.x) / 2, y: a.y - 10 + i }))
    container.remove()
    return column.reduce((sum, alpha) => sum + alpha, 0)
  }

  const thin = await inkAcrossEdge(0.6)
  expect(thin).toBeGreaterThan(0)
  expect(await inkAcrossEdge(1.6)).toBeGreaterThan(thin * 1.5)
})

// Alpha every pixel along the level edge from a to b, clear of the two nodes.
async function alongEdge(container: HTMLElement, view: View) {
  const [a, b] = view.getNodes()
  const painted = await snapshot(container)
  const alphas: number[] = []
  for (let x = a.x + 15; x < b.x - 15; x++) alphas.push(alphaAt(painted, { x, y: a.y }))
  return alphas
}

// ab runs level from a (0, 0) to b (10, 0). Its route goes up to y = 4 and across, so that it leaves the straight line.
const bent: [number, number][] = [[0, 0], [0, 4], [10, 4], [10, 0]]

// Where a point of the graph is on screen, from the level pair a and b: y grows upward in the graph and downward on screen.
function toScreen(view: View) {
  const [a, b] = view.getNodes()
  const scale = (b.x - a.x) / 10
  return ({ x, y }: { x: number; y: number }) => ({ x: a.x + x * scale, y: a.y - y * scale })
}

// The most ink in a 5px square around `point`, which forgives a pixel of antialiasing.
const inkNear = (context: CanvasRenderingContext2D, { x, y }: { x: number; y: number }) =>
  Math.max(...[-2, 0, 2].flatMap((dx) => [-2, 0, 2].map((dy) => alphaAt(context, { x: x + dx, y: y + dy }))))

test('an edge with a route is drawn along it, bends and all, not straight', async () => {
  const graph = fixture()
  graph.setEdgeAttribute('ab', 'route', bent)
  const { container, view } = await mounted(graph, { edgeStyle: () => ({ size: 3 }) })
  const screen = toScreen(view)
  const painted = await snapshot(container)

  // The middle of the leg across the top is inked, and the straight line it replaces is not.
  expect(inkNear(painted, screen({ x: 5, y: 4 }))).toBeGreaterThan(200)
  expect(inkNear(painted, screen({ x: 5, y: 0 }))).toBe(0)
  // So are the corners and the legs up and down.
  for (const point of [{ x: 0, y: 2 }, { x: 0.5, y: 4 }, { x: 9.5, y: 4 }, { x: 10, y: 2 }]) {
    expect(inkNear(painted, screen(point))).toBeGreaterThan(200)
  }
})

test('a route given or changed after the view is mounted is drawn', async () => {
  const graph = fixture()
  const { container, view } = await mounted(graph, { edgeStyle: () => ({ size: 3 }) })
  const screen = toScreen(view)
  expect(inkNear(await snapshot(container), screen({ x: 5, y: 0 }))).toBeGreaterThan(200)

  graph.setEdgeAttribute('ab', 'route', bent)
  const painted = await snapshot(container)
  expect(inkNear(painted, screen({ x: 5, y: 4 }))).toBeGreaterThan(200)
  expect(inkNear(painted, screen({ x: 5, y: 0 }))).toBe(0)

  graph.removeEdgeAttribute('ab', 'route')
  expect(inkNear(await snapshot(container), screen({ x: 5, y: 0 }))).toBeGreaterThan(200)
})

test('a route stays where it is in the graph when a node of its edge moves, and its end follows the node', async () => {
  const graph = fixture()
  graph.setEdgeAttribute('ab', 'route', bent)
  const { container, view } = await mounted(graph, { edgeStyle: () => ({ size: 3 }) })
  graph.setNodeAttribute('b', 'x', 20)
  const painted = await snapshot(container)
  const [a, b] = view.getNodes()
  const screen = ({ x, y }: { x: number; y: number }) => ({ x: a.x + (x * (b.x - a.x)) / 20, y: a.y - (y * (b.x - a.x)) / 20 })

  // The route's own bends are where they were, so the leg across the top is still 4 up and ends at 10 across.
  expect(inkNear(painted, screen({ x: 5, y: 4 }))).toBeGreaterThan(200)
  expect(inkNear(painted, screen({ x: 5, y: 0 }))).toBe(0)
  // From the route's end the edge runs on to b, where it now is.
  expect(inkNear(painted, screen({ x: 15, y: 0 }))).toBeGreaterThan(200)
})

test('a self-loop is still drawn, with or without routes in the graph', async () => {
  const inkAround = async (loop: boolean) => {
    const graph = fixture()
    graph.addNode('d', { x: 5, y: -4 })
    if (loop) graph.addEdgeWithKey('dd', 'd', 'd')
    graph.setEdgeAttribute('ab', 'route', bent)
    const { container, view } = await mounted(graph, { edgeStyle: () => ({ size: 3 }) })
    const painted = await snapshot(container)
    const d = view.getNodes().find((node) => node.id === 'd')!
    let ink = 0
    for (let x = -40; x <= 40; x++) for (let y = -40; y <= 40; y++) ink += alphaAt(painted, { x: d.x + x, y: d.y + y }) > 128 ? 1 : 0
    container.remove()
    return ink
  }

  expect(await inkAround(true)).toBeGreaterThan((await inkAround(false)) + 20)
})

test('a routed edge takes the dash, color, and filter of any other', async () => {
  const graph = fixture()
  graph.setEdgeAttribute('ab', 'route', bent)
  const { container, view } = await mounted(graph, { edgeStyle: () => ({ size: 3, dash: true }), theme: { dimColor: '#ff00ff' } })
  view.filter((_, id) => id === 'c') // dims a, b and so their edge
  expect(view.getEdges()[0]).toMatchObject({ id: 'ab', color: '#ff00ff' })
  const screen = toScreen(view)
  const painted = await snapshot(container)

  // Along the leg across the top, from 1 to 9, there are gaps.
  const alphas = Array.from({ length: 8 * 10 }, (_, i) => {
    const { x, y } = screen({ x: 1 + i / 10, y: 4 })
    return Math.max(...[-2, 0, 2].map((dy) => alphaAt(painted, { x, y: y + dy })))
  })
  expect(Math.min(...alphas)).toBeLessThan(50)
  expect(Math.max(...alphas)).toBeGreaterThan(200)
})

test('a dashed edge has gaps, and a plain edge has none', async () => {
  const solid = await mounted(fixture(), { edgeStyle: () => ({ size: 3 }) })
  solid.view.getNodes() // the graph is drawn once mounted
  const unbroken = await alongEdge(solid.container, solid.view)
  expect(Math.min(...unbroken)).toBeGreaterThan(200)

  const dashed = await mounted(fixture(), { edgeStyle: () => ({ size: 3, dash: true }) })
  const broken = await alongEdge(dashed.container, dashed.view)
  expect(Math.min(...broken)).toBeLessThan(50)
  expect(Math.max(...broken)).toBeGreaterThan(200)
})

test('a dash pattern sets the dash and gap lengths in pixels', async () => {
  const lengths = async (dash: [number, number]) => {
    const { container, view } = await mounted(fixture(), { edgeStyle: () => ({ size: 3, dash }) })
    const alphas = await alongEdge(container, view)
    container.remove()
    return alphas.filter((alpha) => alpha > 128).length / alphas.length
  }
  // The share of the edge inked is dash / (dash + gap).
  expect(await lengths([4, 12])).toBeLessThan(0.35)
  expect(await lengths([12, 4])).toBeGreaterThan(0.65)
})

test('a dimmed edge keeps its dash', async () => {
  const { container, view } = await mounted(fixture(), {
    edgeStyle: () => ({ size: 3, dash: true }),
    theme: { dimColor: '#ff00ff' },
  })
  view.filter((attributes, id) => id === 'c') // rejects a and b, so dims the edge between them
  expect(view.getEdges()).toMatchObject([{ id: 'ab', color: '#ff00ff' }, { id: 'bc', color: '#ff00ff' }])
  const alphas = await alongEdge(container, view)
  expect(Math.min(...alphas)).toBeLessThan(50)
  expect(Math.max(...alphas)).toBeGreaterThan(200)
})

test('hovering a node highlights it over its style rule, in the theme color', async () => {
  const { container, view } = await mounted(fixture(), {
    nodeStyle: () => ({ color: '#00ff00' }),
    theme: { highlightColor: '#ff00ff' },
  })
  const [{ x, y }] = view.getNodes()
  const colorOfA = () => view.getNodes()[0].color

  await userEvent.hover(container, { position: { x, y } })
  await expect.poll(colorOfA).toBe('#ff00ff')

  await userEvent.hover(container, { position: { x: 1, y: 1 } })
  await expect.poll(colorOfA).toBe('#00ff00')
})

test('zooming, panning and selecting do not restyle the rest of the graph', async () => {
  let styled = 0
  const count = () => (styled++, {})
  const { container, view } = await mounted(fixture(), { nodeStyle: count, edgeStyle: count })
  let ratio = 1
  view.on('cameraChange', (camera) => (ratio = camera.ratio))
  container.focus()
  // Labels fade in between ratios of 1 and 0.4, and the nodes are restyled as they do. Out here they are not.
  await userEvent.keyboard('-')
  await redrawn()
  styled = 0

  await userEvent.keyboard('-')
  // Along the top, clear of the nodes: a node under the pointer fades to its hover color.
  await userEvent.dragAndDrop(container, container, { sourcePosition: { x: 2, y: 2 }, targetPosition: { x: 42, y: 2 }, steps: 5 })
  await redrawn()
  expect(ratio).toBeGreaterThan(2)
  expect(styled).toBe(0)

  view.select(['a'])
  await redrawn()
  expect(styled).toBe(1)
})

const emptySpot = { x: 2, y: 2 }

async function clickable(options?: ViewOptions) {
  const graph = fixture()
  const { container, view } = await mounted(graph, options)
  const [a, b, c] = view.getNodes().map(({ x, y }) => ({ x, y }))
  const click = (position: { x: number; y: number }, modifiers?: ('Shift' | 'Meta')[]) =>
    userEvent.click(container, { position, modifiers })
  const onEdge = { x: (a.x + b.x) / 2, y: a.y }
  return { graph, container, view, a, b, c, onEdge, click }
}

test('a click replaces the selection, Shift or Cmd adds or removes, and a stage click clears it', async () => {
  const { view, a, b, c, click } = await clickable({ theme: { selectionColor: '#ff00ff' } })

  await click(a)
  expect(view.getSelection()).toEqual(['a'])
  await expect.poll(() => view.getNodes()[0].color).toBe('#ff00ff')

  await click(b)
  expect(view.getSelection()).toEqual(['b'])
  await expect.poll(() => view.getNodes()[0].color).not.toBe('#ff00ff')

  // These follow each other fast enough for Sigma to report some as double clicks.
  await click(a, ['Shift'])
  await click(c, ['Meta'])
  expect(view.getSelection()).toEqual(['b', 'a', 'c'])
  await click(a, ['Meta'])
  await click(b, ['Shift'])
  expect(view.getSelection()).toEqual(['c'])

  await click(emptySpot)
  expect(view.getSelection()).toEqual([])
})

// Everything the named events deliver, in order. `originalEvent` is reduced to whether it is a DOM event.
function record(view: View, ...names: (keyof ViewEvents)[]) {
  const seen: unknown[] = []
  for (const name of names) {
    view.on(name, (payload) =>
      seen.push([name, 'originalEvent' in payload ? { ...payload, originalEvent: payload.originalEvent instanceof Event } : payload]),
    )
  }
  return seen
}

test('clicks are reported, after the selection they changed', async () => {
  const { view, a, click } = await clickable()
  const seen = record(view, 'nodeClick', 'stageClick', 'selectionChange')

  await click(a)
  await click(a) // already selected, so the selection does not change
  await click(emptySpot)

  expect(seen).toEqual([
    ['selectionChange', { ids: ['a'] }],
    ['nodeClick', { id: 'a', originalEvent: true }],
    ['nodeClick', { id: 'a', originalEvent: true }],
    ['selectionChange', { ids: [] }],
    ['stageClick', { originalEvent: true }],
  ])
})

test('quick clicks all count, and a double click never zooms', async () => {
  const { container, view, a, click } = await clickable()
  const seen = record(view, 'nodeClick', 'stageClick', 'cameraChange')

  await userEvent.dblClick(container, { position: a })
  await click(emptySpot)
  await userEvent.dblClick(container, { position: emptySpot })
  await new Promise((resolve) => setTimeout(resolve, 300)) // longer than a zoom takes to start

  const nodeClick = ['nodeClick', { id: 'a', originalEvent: true }]
  const stageClick = ['stageClick', { originalEvent: true }]
  expect(seen).toEqual([nodeClick, nodeClick, stageClick, stageClick, stageClick])
})

test('nodeHover gives the id on enter and null on leave, until unsubscribed', async () => {
  const { container, view, a } = await clickable()
  await userEvent.hover(container, { position: emptySpot })
  const seen: (string | null)[] = []
  const unsubscribe = view.on('nodeHover', ({ id }) => seen.push(id))

  await userEvent.hover(container, { position: a })
  await expect.poll(() => seen).toEqual(['a'])
  await userEvent.hover(container, { position: emptySpot })
  await expect.poll(() => seen).toEqual(['a', null])

  unsubscribe()
  await userEvent.hover(container, { position: a })
  await expect.poll(() => view.getNodes()[0].color).toBe('#1d4ed8')
  expect(seen).toEqual(['a', null])
})

// Two frames: one for the view to redraw what can be hit, one for that to be on screen.
const redrawn = async () => {
  await frame()
  await frame()
}

test('edges can be hit only while an edge listener is attached', async () => {
  const { view, a, onEdge, click } = await clickable()
  const seen = record(view, 'stageClick')
  await click(a)

  await click(onEdge) // no edge listener, so this is empty space
  expect(seen).toEqual([['stageClick', { originalEvent: true }]])
  expect(view.getSelection()).toEqual([])

  const clicked: string[] = []
  const unsubscribe = view.on('edgeClick', ({ id }) => clicked.push(id))
  await redrawn()
  await click(a)
  await click(onEdge)
  expect(clicked).toEqual(['ab'])
  expect(view.getSelection()).toEqual(['a']) // an edge click is not a stage click
  expect(seen).toHaveLength(1)

  unsubscribe()
  await redrawn()
  await click(onEdge)
  expect(clicked).toEqual(['ab'])
  expect(seen).toHaveLength(2)
})

test('edgeHover gives the id on enter and null on leave', async () => {
  const { container, view, onEdge } = await clickable()
  await userEvent.hover(container, { position: emptySpot })
  const seen = record(view, 'edgeHover')
  await redrawn()

  await userEvent.hover(container, { position: onEdge })
  await expect.poll(() => seen).toEqual([['edgeHover', { id: 'ab', originalEvent: true }]])
  await userEvent.hover(container, { position: emptySpot })
  await expect.poll(() => seen.at(-1)).toEqual(['edgeHover', { id: null, originalEvent: true }])
})

test('an edge listener may be unsubscribed after the view is destroyed', async () => {
  const { view } = await clickable()
  const unsubscribe = view.on('edgeHover', () => {})

  view.destroy()
  unsubscribe()
  await redrawn() // a redraw asked for by a destroyed view would fail here
})

test('cameraChange gives the camera as the user moves it', async () => {
  const { container, view } = await clickable()
  const seen: ViewEvents['cameraChange'][] = []
  view.on('cameraChange', (camera) => seen.push(camera))

  await userEvent.dragAndDrop(container, container, { sourcePosition: emptySpot, targetPosition: { x: 102, y: 2 } })

  await expect.poll(() => seen.length).toBeGreaterThan(0)
  // Dragging the graph to the right moves the camera left of where it started, at the middle.
  expect(seen.at(-1)!.x).toBeLessThan(0.5)
  expect(seen.at(-1)).toEqual({ x: expect.any(Number), y: expect.any(Number), ratio: 1, angle: 0 })
})

test('select and clearSelection change the selection, and report only real changes', async () => {
  const { view } = await clickable()
  const seen = record(view, 'selectionChange')

  view.select(['b', 'a', 'a', 'nope'])
  view.select(['a', 'b']) // the same nodes
  expect(view.getSelection()).toEqual(['b', 'a'])
  view.clearSelection()
  view.clearSelection()

  expect(seen).toEqual([
    ['selectionChange', { ids: ['b', 'a'] }],
    ['selectionChange', { ids: [] }],
  ])
})

test('a node removed from the graph leaves the selection', async () => {
  const { graph, view } = await clickable()
  view.select(['a', 'b'])
  const seen = record(view, 'selectionChange')

  graph.dropNode('c') // not selected
  graph.dropNode('a')
  expect(view.getSelection()).toEqual(['b'])
  graph.clear()
  expect(view.getSelection()).toEqual([])

  expect(seen).toEqual([
    ['selectionChange', { ids: ['b'] }],
    ['selectionChange', { ids: [] }],
  ])
})

test('panning is not a click, however soon it follows another', async () => {
  const { container, view, a, click } = await clickable()
  await click(a)
  const seen = record(view, 'nodeClick', 'stageClick', 'selectionChange')
  const pan = () =>
    userEvent.dragAndDrop(container, container, {
      sourcePosition: emptySpot,
      targetPosition: { x: 42, y: 2 },
      steps: 10,
    })

  await pan()
  await pan()

  expect(seen).toEqual([])
  expect(view.getSelection()).toEqual(['a'])
})

test('removing the hovered node or edge from the graph reports a leave', async () => {
  const { graph, container, view, a, onEdge } = await clickable()
  await userEvent.hover(container, { position: emptySpot })
  const seen: [string, string | null][] = []
  view.on('nodeHover', ({ id }) => seen.push(['node', id]))
  view.on('edgeHover', ({ id }) => seen.push(['edge', id]))
  await redrawn()

  await userEvent.hover(container, { position: onEdge })
  await expect.poll(() => seen).toEqual([['edge', 'ab']])
  graph.dropEdge('ab')
  expect(seen.at(-1)).toEqual(['edge', null])

  await userEvent.hover(container, { position: a })
  await expect.poll(() => seen.at(-1)).toEqual(['node', 'a'])
  graph.dropNode('a')
  expect(seen.slice(2)).toEqual([
    ['node', 'a'],
    ['node', null],
  ])
})

test('selecting on a destroyed view does nothing', async () => {
  const { view } = await clickable()

  view.destroy()
  view.select(['a'])
  await redrawn() // a redraw asked for by a destroyed view would fail here

  expect(view.getSelection()).toEqual([])
})

// How many pixels on a horizontal line through the node, from `from` to `to` pixels right of its center, are inked.
async function inkedRight(container: HTMLElement, { x, y }: { x: number; y: number }, from: number, to: number) {
  const painted = await snapshot(container)
  let inked = 0
  for (let at = from; at < to; at++) if (alphaAt(painted, { x: x + at, y }) > 40) inked++
  return inked
}

const labeled = () =>
  toGraph({ version: 1, nodes: [{ id: 'a', metadata: { x: 0, y: 0, label: 'A long node label' } }], edges: [] })

test('a node is a dot with its label below by default, and a box around its label with the box template', async () => {
  const dot = await mounted(labeled(), { nodeStyle: () => ({ size: 10, color: '#000000' }) })
  const [dotNode] = dot.view.getNodes()
  const beside = await inkedRight(dot.container, dotNode, 12, 60)
  expect(beside).toBe(0) // the label is below, not beside

  const box = await mounted(labeled(), { nodeStyle: () => ({ size: 3, color: '#000000', template: 'box' }) })
  const [boxNode] = box.view.getNodes()
  expect(await inkedRight(box.container, boxNode, 12, 60)).toBeGreaterThan(0) // the label's text and its box
})

test('a box node shows no dot, and can still be hovered', async () => {
  const { container, view } = await mounted(labeled(), { nodeStyle: () => ({ size: 20, color: '#000000', template: 'box' }) })
  const [{ x, y }] = view.getNodes()
  const seen: (string | null)[] = []
  view.on('nodeHover', ({ id }) => seen.push(id))

  // The box is about 20px tall; a dot of radius 20 would stand out above it.
  const painted = await snapshot(container)
  expect(alphaAt(painted, { x, y: y - 15 })).toBe(0)

  await userEvent.hover(container, { position: { x, y } })
  await expect.poll(() => seen).toEqual(['a'])
})

test('a label is drawn over every node, selected and hovered ones included', async () => {
  const graph = toGraph({
    version: 1,
    nodes: [
      { id: 'a', metadata: { x: 0, y: 0, label: 'A long node label' } },
      { id: 'b', metadata: { x: 0.001, y: 0 } },
      // The view stretches the nodes over its size, so these keep a and b together in the middle.
      { id: 'left', metadata: { x: -10, y: 0 } },
      { id: 'right', metadata: { x: 10, y: 0 } },
    ],
    edges: [],
  })
  const { container, view } = await mounted(graph, {
    // `a` is a box so that its label is shown at once; `b` is a dot big enough to cover it.
    nodeStyle: (attributes) =>
      attributes.label ? { size: 3, color: '#000000', template: 'box' } : { size: 100, color: '#00ff00' },
    theme: { selectionColor: '#00ff00', highlightColor: '#00ff00' },
  })
  const [{ x, y }] = view.getNodes()
  // Black pixels within the box: the label's text, if it is not painted over.
  const inked = async () => {
    const painted = await snapshot(container)
    let count = 0
    for (let dx = -50; dx < 50; dx++) {
      const [red, green, blue, alpha] = painted.getImageData(Math.round(x + dx), Math.round(y), 1, 1).data
      if (alpha > 200 && red < 80 && green < 80 && blue < 80) count++
    }
    return count
  }
  expect(await inked()).toBeGreaterThan(0)

  view.select(['b'])
  await expect.poll(inked).toBeGreaterThan(0) // after the redraw the selection asks for

  view.select([])
  await userEvent.hover(container, { position: { x: x + 40, y: y + 30 } }) // on b, clear of a's label
  await expect.poll(inked).toBeGreaterThan(0)
})

test('an app can draw nodes its own way with nodeTemplates', async () => {
  const graph = labeled()
  const { container, view } = await mounted(graph, {
    nodeStyle: () => ({ size: 10, color: '#000000' }),
    nodeTemplates: { default: () => ({ labelPosition: 'right' }) },
  })
  container.focus()
  await userEvent.keyboard('++') // labels are hidden at the starting zoom
  await redrawn()
  graph.setNodeAttribute('a', 'size', 3) // asks for a fresh frame
  expect(await inkedRight(container, view.getNodes()[0], 12, 60)).toBeGreaterThan(0)
})

test('hovering a node fades it to the highlight color, and does not outline it and its label', async () => {
  const { container, view } = await mounted(labeled(), {
    nodeStyle: () => ({ size: 10, color: '#00ff00' }),
    theme: { highlightColor: '#ff00ff' },
  })
  const [{ x, y }] = view.getNodes()
  await userEvent.hover(container, { position: { x, y } })
  // Not at once, but within a moment.
  expect(view.getNodes()[0].color).not.toBe('#ff00ff')
  await expect.poll(() => view.getNodes()[0].color).toBe('#ff00ff')
  // Sigma's own hover draws a shadowed box around the node and its label. The label is below, so nothing is to the right.
  expect(await inkedRight(container, { x, y }, 14, 40)).toBe(0)
  const shadow = await snapshot(container)
  expect(alphaAt(shadow, { x: x + 16, y })).toBe(0)
})

test('labels fade in with zoom instead of appearing at once', async () => {
  const graph = labeled()
  const { container, view } = await mounted(graph, { nodeStyle: () => ({ size: 3, color: '#000000' }) })
  container.focus()
  // The label is below the node, so its ink is in the box under it.
  const ink = async () => {
    await redrawn()
    graph.setNodeAttribute('a', 'size', 3) // asks for a fresh frame
    const [node] = view.getNodes()
    const painted = await snapshot(container)
    let inked = 0
    for (let dx = -40; dx < 40; dx++) {
      for (let dy = 8; dy < 40; dy++) inked += painted.getImageData(Math.round(node.x + dx), Math.round(node.y + dy), 1, 1).data[3]
    }
    return inked
  }
  const far = await ink() // ratio 1
  await userEvent.keyboard('++') // 0.44
  const middle = await ink()
  await userEvent.keyboard('++') // 0.2
  const near = await ink()
  expect(far).toBe(0)
  expect(middle).toBeGreaterThan(0)
  expect(near).toBeGreaterThan(middle)
})

// a is a box 400 × 100 in graph units, and b is 1000 units to its right, which gives the scale on screen.
// `left` keeps a in the middle, as the view frames the nodes' centers, not their boxes.
const sized = (label = 'Box') =>
  toGraph({
    version: 1,
    nodes: [
      { id: 'a', metadata: { x: 0, y: 0, width: 400, height: 100, label } },
      { id: 'b', metadata: { x: 1000, y: 0 } },
      { id: 'left', metadata: { x: -1000, y: 0 } },
    ],
    edges: [],
  })

// The first and last inked pixel on a line through `center`, along `x` or `y`, within `reach` pixels.
function inkedSpan(painted: CanvasRenderingContext2D, center: { x: number; y: number }, along: 'x' | 'y', reach = 120) {
  const inked: number[] = []
  for (let at = -reach; at <= reach; at++) {
    const point = along === 'x' ? { x: center.x + at, y: center.y } : { x: center.x, y: center.y + at }
    if (alphaAt(painted, point) > 40) inked.push(at)
  }
  return inked.length ? inked[inked.length - 1] - inked[0] : 0
}

const boxStyle: ViewOptions = {
  nodeStyle: (attributes) => (attributes.width ? { color: '#000000', template: 'box' } : { size: 1, color: '#000000' }),
}

test('a box node with a width and height is drawn that size in graph units, and scales as the view zooms', async () => {
  const graph = sized()
  const { container, view } = await mounted(graph, boxStyle)
  const measure = async () => {
    await redrawn()
    graph.setNodeAttribute('b', 'size', 1) // asks for a fresh frame
    const [a, b] = view.getNodes()
    const scale = (b.x - a.x) / 1000
    const painted = await snapshot(container)
    return { scale, width: inkedSpan(painted, a, 'x'), height: inkedSpan(painted, a, 'y') }
  }
  const far = await measure()
  expect(far.width).toBeCloseTo(400 * far.scale, -1)
  expect(far.height).toBeCloseTo(100 * far.scale, -1)

  container.focus()
  await userEvent.keyboard('+')
  const near = await measure()
  expect(near.scale).toBeGreaterThan(far.scale * 1.4)
  expect(near.width).toBeCloseTo(400 * near.scale, -1)
  expect(near.height).toBeCloseTo(100 * near.scale, -1)
})

test('a box node keeps its size in graph units when a layout spreads the graph out', async () => {
  const graph = sized()
  const { container, view } = await mounted(graph, boxStyle)
  await redrawn()
  // Twice as wide a graph fits the view at half the scale.
  graph.setNodeAttribute('b', 'x', 2000)
  graph.setNodeAttribute('left', 'x', -2000)
  await redrawn()
  await redrawn()
  graph.setNodeAttribute('b', 'size', 1) // asks for a fresh frame
  const [a, b] = view.getNodes()
  const scale = (b.x - a.x) / 2000
  const painted = await snapshot(container)
  expect(inkedSpan(painted, a, 'x')).toBeCloseTo(400 * scale, -1)
})

test('a box node label is cut to fit inside it, and hidden once the box is too short for it', async () => {
  const graph = sized('A long node label that runs on')
  const { container, view } = await mounted(graph, boxStyle)
  const inkOnRow = async (from: number, to: number) => {
    await redrawn()
    graph.setNodeAttribute('b', 'size', 1) // asks for a fresh frame
    const [a, b] = view.getNodes()
    const half = (200 * (b.x - a.x)) / 1000 // half the box's width on screen
    const painted = await snapshot(container)
    let inked = 0
    // Dark pixels: the box is filled in white.
    for (let at = from * half; at < to * half; at++) {
      const [red, , , alpha] = painted.getImageData(Math.round(a.x + at), Math.round(a.y), 1, 1).data
      if (alpha > 40 && red < 128) inked++
    }
    return inked
  }
  // The box is 16px tall at the starting zoom, room for a line.
  expect(await inkOnRow(-0.8, 0.8)).toBeGreaterThan(0) // the label
  expect(await inkOnRow(1.15, 2)).toBe(0) // which does not run out of the box

  container.focus()
  await userEvent.keyboard('-') // about 11px tall
  expect(await inkOnRow(-0.8, 0.8)).toBe(0)
})

test('a box node is filled in the theme background', async () => {
  const graph = labeled()
  const { container, view } = await mounted(graph, {
    nodeStyle: () => ({ size: 3, color: '#000000', template: 'box' }),
    theme: { backgroundColor: '#ff0000' },
  })
  await redrawn()
  graph.setNodeAttribute('a', 'size', 3) // asks for a fresh frame
  const [{ x, y }] = view.getNodes()
  const painted = await snapshot(container)
  let red = 0
  for (let dx = -60; dx < 60; dx++) {
    const [r, g, b, a] = painted.getImageData(Math.round(x + dx), Math.round(y), 1, 1).data
    if (r > 200 && g < 60 && b < 60 && a > 200) red++
  }
  expect(red).toBeGreaterThan(0)
})
