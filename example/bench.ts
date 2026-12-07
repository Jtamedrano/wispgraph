import type { View } from 'wispgraph'
import { frameStats } from './frame-stats.js'

const GESTURE_MS = 5_000 // of panning, then of zooming
const CIRCLE_MS = 1_000 // one turn of the drag
const RADIUS = 200
// The scroll turns round past these camera ratios. The view starts at 1, and smaller is closer.
// By ratio, not by time: scrolls of equal length in and out do not cancel, so the zoom would drift.
const CLOSEST = 0.5
const FARTHEST = 1.5

// Sigma's own pointer layer, so that the input is handled as a mouse's or a trackpad's is.
function gestures(container: HTMLElement, ratio: () => number) {
  const layer = container.querySelector('.sigma-mouse')!
  const { x, y, width, height } = layer.getBoundingClientRect()
  const atMiddle = { bubbles: true, pointerType: 'mouse', clientX: x + width / 2, clientY: y + height / 2 }
  const pointer = (type: string, dx: number, dy: number) =>
    layer.dispatchEvent(new PointerEvent(type, { ...atMiddle, clientX: atMiddle.clientX + dx, clientY: atMiddle.clientY + dy }))
  let deltaY = -100 // inwards
  return {
    /** Holds the button down and drags round a circle. */
    pan(frame: number, time: number) {
      const angle = (time / CIRCLE_MS) * 2 * Math.PI
      pointer(frame ? 'pointermove' : 'pointerdown', RADIUS * (Math.cos(angle) - 1), RADIUS * Math.sin(angle))
    },
    release: () => pointer('pointerup', 0, 0),
    /** Scrolls a step every frame, in and out. */
    zoom() {
      if (ratio() < CLOSEST) deltaY = 100
      else if (ratio() > FARTHEST) deltaY = -100
      layer.dispatchEvent(new WheelEvent('wheel', { ...atMiddle, deltaY }))
    },
  }
}

const nextFrame = () => new Promise<number>(requestAnimationFrame)

/** The times between animation frames for as long as `more`, called in each frame before it is drawn, returns true. */
async function frameTimes(more: (frame: number, now: number) => boolean) {
  const times: number[] = []
  let last = await nextFrame()
  while (more(times.length, last)) {
    const now = await nextFrame()
    times.push(now - last)
    last = now
  }
  return times
}

/** The frame times of one gesture, kept up for `GESTURE_MS`. */
function during(gesture: (frame: number, time: number) => void) {
  let start: number | undefined
  return frameTimes((frame, now) => {
    const time = now - (start ??= now)
    if (time >= GESTURE_MS) return false
    gesture(frame, time)
    return true
  })
}

/** Times one layout run, then dragging and scrolling the view in `container`. */
export async function bench(view: View, container: HTMLElement, runLayout: () => Promise<number | undefined>) {
  let layingOut = true
  const framesOfLayout = frameTimes(() => layingOut)
  await nextFrame() // so that the recording starts before the layout does
  const layoutMs = await runLayout()
  await nextFrame() // and ends after the view has drawn the result
  layingOut = false
  if (layoutMs === undefined) return // the site's status says why
  const layoutFrames = frameStats(await framesOfLayout)

  const ratios: number[] = []
  const off = view.on('cameraChange', ({ ratio }) => ratios.push(ratio))
  const { pan, release, zoom } = gestures(container, () => ratios.at(-1) ?? 1)
  const panTimes = await during(pan)
  release()
  const zoomTimes = await during(zoom)
  off()

  return {
    layoutMs,
    layoutFrames,
    pan: frameStats(panTimes),
    zoom: frameStats(zoomTimes),
    // Shows that the camera followed.
    camera: { moves: ratios.length, minRatio: Math.min(...ratios), maxRatio: Math.max(...ratios) },
    window: `${innerWidth}×${innerHeight} at ${devicePixelRatio}x`,
  }
}
