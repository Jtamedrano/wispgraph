import { afterEach, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { mount, toGraph, type View } from './index.js'

// A path a - b - c - d
const fixture = () =>
  toGraph({
    version: 1,
    nodes: [
      { id: 'a', kind: 'file', metadata: { x: 0, y: 0 } },
      { id: 'b', kind: 'file', metadata: { x: 10, y: 0 } },
      { id: 'c', metadata: { x: 20, y: 0 } },
      { id: 'd', kind: 'file', metadata: { x: 30, y: 20 } },
    ],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
      { id: 'cd', source: 'c', target: 'd' },
    ],
  })

const views: View[] = []

async function mounted(graph = fixture(), height = 300) {
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = `width: 400px; height: ${height}px`
  const view = await mount(container, graph, { theme: { dimColor: '#ff00ff' } })
  views.push(view)
  return { graph, container, view }
}

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy())
  document.body.replaceChildren()
})

const ids = (items: { id: string }[]) => items.map(({ id }) => id)
const dimmed = (view: View) => ids([...view.getNodes(), ...view.getEdges()].filter(({ color }) => color === '#ff00ff'))
const drawn = (view: View) => ids([...view.getNodes(), ...view.getEdges()])
const isFile = ({ kind }: { kind?: string }) => kind === 'file'

test('a filter dims the nodes it rejects and their edges, until replaced or cleared', async () => {
  const { view } = await mounted()

  view.filter(isFile)
  expect(dimmed(view)).toEqual(['c', 'bc', 'cd'])

  view.filter((_, id) => id !== 'a')
  expect(dimmed(view)).toEqual(['a', 'ab'])

  view.clearFilter()
  expect(dimmed(view)).toEqual([])
})

// Where a node is drawn, to click or hover it.
const at = (view: View, id: string) => {
  const { x, y } = view.getNodes().find((node) => node.id === id)!
  return { x, y }
}

test('a hide filter leaves rejected nodes and their edges undrawn and not interactive', async () => {
  const { container, view } = await mounted()
  const c = at(view, 'c')
  const a = at(view, 'a')

  view.filter(isFile, { mode: 'hide' })
  expect(drawn(view)).toEqual(['a', 'b', 'd', 'ab'])
  expect(at(view, 'a')).toEqual(a) // hiding does not move what is left

  const clicked: string[] = []
  view.on('nodeClick', ({ id }) => clicked.push(id))
  view.on('stageClick', () => clicked.push('stage'))
  await userEvent.click(container, { position: c })
  expect(clicked).toEqual(['stage'])
  view.select(['c'])
  expect(view.getSelection()).toEqual([])

  view.clearFilter()
  expect(drawn(view)).toEqual(['a', 'b', 'c', 'd', 'ab', 'bc', 'cd'])
})

test('hiding a selected node drops it from the selection; dimming one does not', async () => {
  const { view } = await mounted()
  view.select(['a', 'c'])
  const seen: string[][] = []
  view.on('selectionChange', ({ ids }) => seen.push(ids))

  view.filter(isFile)
  expect(view.getSelection()).toEqual(['a', 'c'])
  expect(seen).toEqual([])

  view.filter(isFile, { mode: 'hide' })
  expect(view.getSelection()).toEqual(['a'])
  expect(seen).toEqual([['a']])
})

test('focus dims everything outside the neighborhood, until cleared', async () => {
  const { view } = await mounted()

  view.focusNeighborhood('a')
  expect(dimmed(view)).toEqual(['c', 'd', 'bc', 'cd'])
  view.focusNeighborhood('a', { depth: 2 })
  expect(dimmed(view)).toEqual(['d', 'cd'])
  view.focusNeighborhood('nope')
  expect(dimmed(view)).toEqual(['d', 'cd'])

  view.clearFocus()
  expect(dimmed(view)).toEqual([])
})

test('an item is dimmed if the filter dims it or it is outside the focus', async () => {
  const { view } = await mounted()

  view.filter((_, id) => id !== 'a')
  view.focusNeighborhood('b')
  expect(dimmed(view)).toEqual(['a', 'd', 'ab', 'cd'])

  view.clearFocus()
  expect(dimmed(view)).toEqual(['a', 'ab'])
  view.focusNeighborhood('b')
  view.clearFilter()
  expect(dimmed(view)).toEqual(['d', 'cd'])
})

test('hidden wins over focus, and the neighborhood does not reach through hidden nodes', async () => {
  const { view } = await mounted()
  view.focusNeighborhood('a', { depth: 3 })

  view.filter((_, id) => id !== 'c', { mode: 'hide' })
  expect(drawn(view)).toEqual(['a', 'b', 'd', 'ab'])
  expect(dimmed(view)).toEqual(['d']) // reachable only through c

  view.focusNeighborhood('c') // hidden, so nothing happens
  expect(dimmed(view)).toEqual(['d'])

  view.clearFilter()
  expect(dimmed(view)).toEqual([])
})

test('hiding the focused node ends the focus', async () => {
  const { view } = await mounted()
  view.focusNeighborhood('a')

  view.filter((_, id) => id !== 'a', { mode: 'hide' })
  view.clearFilter()

  expect(dimmed(view)).toEqual([])
})

const inside = ({ x, y }: { x: number; y: number }) => x > 0 && x < 400 && y > 0 && y < 300

test('focus animates the camera to fit the neighborhood', async () => {
  const { view } = await mounted()
  const width = () => at(view, 'b').x - at(view, 'a').x
  const before = width()
  let moves = 0
  view.on('cameraChange', () => moves++)

  view.focusNeighborhood('a') // a and b
  await expect.poll(width).toBeGreaterThan(300)
  expect(inside(at(view, 'a')) && inside(at(view, 'b'))).toBe(true)
  expect(inside(at(view, 'd'))).toBe(false)
  expect(moves).toBeGreaterThan(1) // more than a jump
  expect(before).toBeLessThan(200)
})

test('focus on a node with no neighbors centers it without zooming in without end', async () => {
  const graph = fixture()
  graph.addNode('e', { x: 30, y: 0 })
  const { view } = await mounted(graph)
  const ratios: number[] = []
  view.on('cameraChange', ({ ratio }) => ratios.push(ratio))

  view.focusNeighborhood('e')

  await expect.poll(() => Math.hypot(at(view, 'e').x - 200, at(view, 'e').y - 150)).toBeLessThan(1)
  await expect.poll(() => ratios.at(-1)).toBe(0.1)
})

test('the filter and focus follow changes to the graph', async () => {
  const { graph, view } = await mounted()
  view.focusNeighborhood('a')

  graph.addEdgeWithKey('ad', 'a', 'd')
  await expect.poll(() => dimmed(view)).toEqual(['c', 'bc', 'cd'])
  graph.dropNode('a')
  await expect.poll(() => dimmed(view)).toEqual([]) // the focused node is gone

  view.filter(isFile, { mode: 'hide' })
  view.select(['b', 'd'])
  graph.setNodeAttribute('b', 'kind', 'folder')
  await expect.poll(() => drawn(view)).toEqual(['d'])
  expect(view.getSelection()).toEqual(['d'])

  graph.addNode('e', { kind: 'file', x: 0, y: 5 })
  view.select(['e']) // passes the filter, so it can be selected at once
  expect(view.getSelection()).toEqual(['e'])
})

test('a node that changes under a dim filter takes its edges with it', async () => {
  const { graph, view } = await mounted()
  view.filter(isFile)

  graph.setNodeAttribute('c', 'kind', 'file')

  await expect.poll(() => dimmed(view)).toEqual([])
})

test('hiding the hovered node reports a leave, once', async () => {
  const { container, view } = await mounted()
  const c = at(view, 'c')
  await userEvent.hover(container, { position: { x: 2, y: 2 } })
  const seen: (string | null)[] = []
  view.on('nodeHover', ({ id }) => seen.push(id))
  await userEvent.hover(container, { position: c })
  await expect.poll(() => seen).toEqual(['c'])

  view.filter(isFile, { mode: 'hide' })
  expect(seen).toEqual(['c', null])
  await userEvent.hover(container, { position: { x: 3, y: 3 } })
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(seen).toEqual(['c', null])
})

test('filtering and focusing a destroyed view does nothing', async () => {
  const { graph, view } = await mounted()
  view.filter(isFile)
  graph.addNode('e', { x: 0, y: 5 }) // leaves a redraw pending

  view.destroy()
  view.filter(isFile, { mode: 'hide' })
  view.focusNeighborhood('a')
  view.clearFocus()
  view.clearFilter()
  await new Promise((resolve) => setTimeout(resolve, 100)) // a redraw by a destroyed view would fail here
})

test('a handler may end the focus, or the view, while a focus starts', async () => {
  for (const end of ['clearFocus', 'destroy'] as const) {
    const { graph, view } = await mounted()
    view.filter(isFile, { mode: 'hide' })
    view.select(['b'])
    view.on('selectionChange', () => view[end]())

    graph.setNodeAttribute('b', 'kind', 'folder') // hidden, which the focus below is first to notice
    view.focusNeighborhood('a')

    expect(view.getSelection()).toEqual([])
  }
})

test('focus fits the neighborhood in a very short container', async () => {
  const { view } = await mounted(fixture(), 80)

  view.focusNeighborhood('a') // a and b, level with each other

  await expect.poll(() => at(view, 'b').x - at(view, 'a').x).toBeGreaterThan(300)
})
