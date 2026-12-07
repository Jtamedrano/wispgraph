import { afterEach, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { emulateReducedMotion } from './emulate-reduced-motion.js'
import { mount, toGraph, type View, type ViewEvents, type ViewOptions } from './index.js'

// A path a - b - c
const fixture = () =>
  toGraph({
    version: 1,
    nodes: [
      { id: 'a', metadata: { x: 0, y: 0, label: 'Alpha' } },
      { id: 'b', metadata: { x: 10, y: 0 } },
      { id: 'c', metadata: { x: 30, y: 20 } },
    ],
    edges: [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
    ],
  })

const views: View[] = []

async function mounted(options?: ViewOptions) {
  const graph = fixture()
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 300px'
  const view = await mount(container, graph, { theme: { dimColor: '#ff00ff' }, ...options })
  views.push(view)
  const cameras: ViewEvents['cameraChange'][] = []
  view.on('cameraChange', (camera) => cameras.push(camera))
  return { graph, container, view, cameras }
}

afterEach(async () => {
  views.splice(0).forEach((view) => view.destroy())
  document.body.replaceChildren()
  await emulateReducedMotion(false)
})

const press = (keys: string) => userEvent.keyboard(keys)
const dimmed = (view: View) => view.getNodes().filter(({ color }) => color === '#ff00ff').map(({ id }) => id)

test('Tab reaches the view, which shows a focus ring', async () => {
  const { container } = await mounted()

  await userEvent.tab()

  expect(document.activeElement).toBe(container)
  expect(container.tabIndex).toBe(0)
  expect(getComputedStyle(container).outlineStyle).not.toBe('none')
})

test('arrow keys pan, and + and - zoom', async () => {
  const { container, cameras } = await mounted()
  container.focus()
  const camera = () => cameras.at(-1)!

  await press('{ArrowRight}')
  expect(camera().x).toBeGreaterThan(0.5)
  const once = camera().x
  await press('{ArrowRight}')
  expect(camera().x - once).toBeCloseTo(once - 0.5) // each press is a whole step
  await press('{ArrowLeft}{ArrowLeft}')
  expect(camera().x).toBeCloseTo(0.5)
  await press('{ArrowUp}') // framed graph `y` grows upward
  expect(camera().y).toBeGreaterThan(0.5)
  await press('{ArrowDown}')
  expect(camera().y).toBeCloseTo(0.5)

  await press('+')
  expect(camera().ratio).toBeLessThan(1)
  await press('-')
  expect(camera().ratio).toBeCloseTo(1)
  await press('-')
  expect(camera().ratio).toBeGreaterThan(1)
})

test('0 animates the camera back to where it started', async () => {
  const { container, cameras } = await mounted()
  container.focus()
  await press('{ArrowRight}{ArrowUp}+')
  const start = { x: 0.5, y: 0.5, ratio: 1, angle: 0 }

  // Dispatched, so as to look before any frame has passed.
  container.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }))

  expect(cameras.at(-1)).not.toEqual(start) // not a jump
  await expect.poll(() => cameras.at(-1)).toEqual(start)
})

test('Escape clears the focus, then the selection', async () => {
  const { container, view } = await mounted()
  container.focus()
  view.select(['a'])
  view.focusNeighborhood('a')

  await press('{Escape}')
  await expect.poll(() => dimmed(view)).toEqual([])
  expect(view.getSelection()).toEqual(['a'])

  await press('{Escape}')
  expect(view.getSelection()).toEqual([])
})

test('a click on the view gives it the keys', async () => {
  const { container, view } = await mounted()
  view.select(['a'])

  await userEvent.click(container, { position: { x: 2, y: 2 } })

  expect(document.activeElement).toBe(container)
})

test('keys do nothing unless the view itself has focus, and browser shortcuts are left alone', async () => {
  const { container, view, cameras } = await mounted()
  const input = container.appendChild(document.createElement('input')) // something of the app's, inside
  view.select(['a'])
  const handled: string[] = []
  const record = (event: KeyboardEvent) => event.defaultPrevented && handled.push(event.key)
  window.addEventListener('keydown', record)

  await press('{ArrowRight}+0{Escape}') // focus is on the page
  input.focus()
  await press('{ArrowRight}+0{Escape}')
  container.focus()
  await press('{Control>}0+-{/Control}{Meta>}{ArrowRight}{/Meta}{Alt>}{ArrowLeft}{/Alt}')
  await press('a')

  window.removeEventListener('keydown', record)
  expect(cameras).toEqual([])
  expect(handled).toEqual([])
  expect(view.getSelection()).toEqual(['a'])
})

test('a key the view acts on is marked as handled', async () => {
  const { container, view } = await mounted()
  container.focus()
  view.select(['a'])
  const seen: [string, boolean][] = []
  const record = (event: KeyboardEvent) => seen.push([event.key, event.defaultPrevented])
  window.addEventListener('keydown', record)

  await press('{ArrowDown}0{Escape}{Escape}')

  window.removeEventListener('keydown', record)
  // The last Escape had nothing to clear, so a dialog around the view could still close on it.
  expect(seen).toEqual([
    ['ArrowDown', true],
    ['0', true],
    ['Escape', true],
    ['Escape', false],
  ])
})

test('the container is a named application for screen readers, until the view is destroyed', async () => {
  const { container, view } = await mounted()
  const named = await mounted({ label: 'Dependencies' })
  const attributes = (element: Element) =>
    ['tabindex', 'role', 'aria-roledescription', 'aria-label'].map((name) => element.getAttribute(name))

  expect(attributes(container)).toEqual(['0', 'application', 'graph', 'Graph'])
  expect(attributes(named.container)).toEqual(['0', 'application', 'graph', 'Dependencies'])

  view.destroy()
  expect(attributes(container)).toEqual([null, null, null, null])
})

test('destroy gives the container back the attributes it came with', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 400px; height: 300px'
  container.setAttribute('aria-label', 'Mine')
  container.setAttribute('tabindex', '-1')
  const view = await mount(container, fixture())

  view.destroy()

  expect(container.getAttribute('aria-label')).toBe('Mine')
  expect(container.getAttribute('tabindex')).toBe('-1')
  expect(container.hasAttribute('role')).toBe(false)
})

test('destroying a view again leaves a newer view in the same container alone', async () => {
  const { container, view } = await mounted()
  view.destroy()
  views.push(await mount(container, fixture()))

  view.destroy()

  expect(container.getAttribute('tabindex')).toBe('0')
  expect(container.getAttribute('aria-label')).toBe('Graph')
  expect(container.querySelector('[aria-live="polite"]')).not.toBeNull()
})

test('a hidden live region announces selection changes', async () => {
  const { graph, container, view } = await mounted()
  const region = container.querySelector<HTMLElement>('[aria-live="polite"]')!
  expect(region.textContent).toBe('')
  expect(region.getBoundingClientRect().width).toBeLessThanOrEqual(1)
  expect(getComputedStyle(region).display).not.toBe('none') // which would hide it from screen readers too

  view.select(['a'])
  expect(region.textContent).toBe('Selected: Alpha')
  view.select(['b']) // no label, so its id
  expect(region.textContent).toBe('Selected: b')
  view.select(['a', 'b', 'c'])
  expect(region.textContent).toBe('3 nodes selected')
  graph.dropNode('c')
  expect(region.textContent).toBe('2 nodes selected')
  view.clearSelection()
  expect(region.textContent).toBe('Selection cleared')
})

test('a message that repeats the last one differs by a no-break space, so that it is read again', async () => {
  const { container, view } = await mounted()
  const region = container.querySelector('[aria-live="polite"]')!
  const said = (ids: string[]) => {
    view.select(ids)
    return region.textContent
  }

  expect(said(['a', 'b'])).toBe('2 nodes selected')
  expect(said(['b', 'c'])).toBe('2 nodes selected\u00a0')
  expect(said(['a', 'c'])).toBe('2 nodes selected')
})

test('a handler that changes the selection again has the last word in the live region', async () => {
  const { container, view } = await mounted()
  view.on('selectionChange', ({ ids }) => ids.length && view.clearSelection())

  view.select(['a'])

  expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe('Selection cleared')
})

test('with reduced motion, the focus fit and the reset jump', async () => {
  const { container, view, cameras } = await mounted()
  await emulateReducedMotion(true) // after mount: the view follows the setting as it changes

  view.focusNeighborhood('a')
  expect(cameras).toHaveLength(1) // there already, with no frames to wait for
  expect(cameras[0].ratio).toBeLessThan(1)

  container.focus()
  await press('0')
  expect(cameras.slice(1)).toEqual([{ x: 0.5, y: 0.5, ratio: 1, angle: 0 }])
})
