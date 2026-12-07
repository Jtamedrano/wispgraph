import { afterEach, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { layoutOrganic, mount, toGraph, type View, type ViewOptions } from './index.js'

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
// Returns the alpha of one pixel, given in CSS pixels from the top left of the container.
async function alphaAt(container: HTMLElement, points: { x: number; y: number }[]): Promise<number[]> {
  await frame()
  const copy = document.createElement('canvas')
  copy.width = container.clientWidth
  copy.height = container.clientHeight
  const context = copy.getContext('2d')!
  for (const canvas of container.querySelectorAll('canvas')) {
    if (canvas.width && canvas.height) context.drawImage(canvas, 0, 0, copy.width, copy.height)
  }
  return points.map(({ x, y }) => context.getImageData(Math.round(x), Math.round(y), 1, 1).data[3])
}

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
  const alphas = await alphaAt(container, [...view.getNodes(), { x: 2, y: 2 }, { x: 100, y: 100 }])
  expect(alphas.map((alpha) => alpha > 250)).toEqual([true, true, true, false, false])
})

test('a view redraws while organic layout runs in its worker', async () => {
  const graph = toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [{ id: 'ab', source: 'a', target: 'b' }],
  })
  const { view } = await mounted(graph) // no positions yet

  let running = true
  // The default duration: with software WebGL the worker's first positions can take half a second.
  const layout = layoutOrganic(graph).finally(() => (running = false))
  const drawings = new Set<string>()
  while (running) {
    await frame()
    if (running) drawings.add(JSON.stringify(view.getNodes()))
  }
  await layout

  expect(drawings.size).toBeGreaterThan(2)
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
