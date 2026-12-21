import { DirectedGraph } from 'graphology'
import type { AbstractGraph, SerializedGraph } from 'graphology-types'
import { layoutOrganic, mount, toGraph, type StyleRule, type View } from 'wispgraph'
import { layoutHierarchical } from 'wispgraph/hierarchical'
import { bench } from './bench.js'
import sigmaModules from './data/sigma-modules.json' with { type: 'json' }
import { findNode, nodeName } from './find-node.js'
import { generate } from './generate.js'

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const dataset = $<HTMLSelectElement>('dataset')
const layout = $<HTMLSelectElement>('layout')
const style = $<HTMLSelectElement>('style')
const pause = $<HTMLButtonElement>('pause')
const forces = $('forces')
const forceForm = forces.querySelector('form')!
const status = $('status')
const search = $<HTMLFormElement>('search')
const query = $<HTMLInputElement>('query')
const names = $('names')
const noMatch = $('no-match')

// Each node kind, or group, has its own color and size. None of the colors is a theme color, so hover and selection
// stand out.
const nodeConfigs: Record<string, { color: string; size: number }> = {
  service: { color: '#0f766e', size: 6 },
  library: { color: '#7e22ce', size: 5 },
  database: { color: '#4d7c0f', size: 7 },
  job: { color: '#be185d', size: 4 },
  // The sigma.js graph's folders.
  root: { color: '#111827', size: 7 },
  core: { color: '#0f766e', size: 6 },
  rendering: { color: '#7e22ce', size: 4 },
  utils: { color: '#4d7c0f', size: 5 },
  primitives: { color: '#be185d', size: 5 },
  types: { color: '#a16207', size: 4 },
}
const edgeColors: Record<string, string> = { calls: '#9ca3af', reads: '#d6a56c' }
const styles: Record<string, { node?: StyleRule; edge?: StyleRule }> = {
  kind: {
    node: ({ kind }) => nodeConfigs[kind] ?? {},
    edge: ({ kind }) => ({ color: edgeColors[kind] }),
  },
  // Edges differ by dash alone, which color-blind users can read. The sigma.js graph has no edge kinds, so draws none.
  dash: {
    node: ({ kind }) => nodeConfigs[kind] ?? {},
    edge: ({ kind }) => ({ color: '#6b7280', size: 1.5, dash: kind === 'reads' }),
  },
  // Each node is a box around its label.
  boxes: {
    node: ({ kind }) => ({ ...nodeConfigs[kind], template: 'box' }),
    edge: ({ kind }) => ({ color: edgeColors[kind] }),
  },
  weight: {
    node: ({ weight }) => ({ color: '#475569', size: weight && 1 + weight * 0.7 }), // the sigma.js graph has no weights
  },
  plain: {},
}

// elkjs's default strategies overflow the worker's call stack on the 10,000-node preset.
const advanced = {
  'elk.separateConnectedComponents': 'false',
  'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
}

// `?bench` measures the 10,000-node preset, `?bench=1000` another; `&layout=hierarchical` the other layout.
const params = new URLSearchParams(location.search)
const benchDataset = params.get('bench')

let graph: AbstractGraph
let view: View | undefined
let run: AbortController | undefined
let running = false

// The demo's organic layout keeps going until paused, so that a viewer can watch it settle; the bench times the default run.
// ponytail: stops after this long, as the layout takes a duration and not "until told". Play starts it again.
const LIVE = 10 * 60 * 1000

// The Forces panel has no units: each slider runs 0 to 100 with the middle as ForceAtlas2's own setting for the graph.
// Each goes up by a factor, not a step, so that a move of the same length feels the same at either end.
// Repulsion has no control: a view fits the graph to its screen, so scaling every distance alike cannot be seen.
// What shows is repulsion against the pull to the center, which `gravity` sets.
let dampingBase = 1 // ForceAtlas2's own `slowDown` for this graph, set on load
function forceSettings() {
  const form = new FormData(forceForm)
  const slider = (name: string) => Number(form.get(name)) / 50 - 1 // -1 to 1
  return {
    gravity: 0.05 * 20 ** slider('cohesion'), // 0.0025 to 1
    slowDown: dampingBase * 4 ** -slider('speed'), // a quarter to four times
    linLogMode: form.has('clusters'),
    adjustSizes: form.has('overlap'),
    outboundAttractionDistribution: form.has('hubs'),
  }
}
let restart: ReturnType<typeof setTimeout>
forceForm.addEventListener('input', () => {
  clearTimeout(restart)
  restart = setTimeout(() => layout.value === 'organic' && runLayout(), 150) // one restart per drag, not per tick
})
// `reset` fires before the controls are put back, so look a tick later.
forceForm.addEventListener('reset', () => setTimeout(() => forceForm.dispatchEvent(new Event('input')), 0))

/** Returns how long the layout took in milliseconds, or nothing if it did not finish. */
async function runLayout() {
  run?.abort()
  const controller = (run = new AbortController())
  const { signal } = controller
  const name = layout.value
  status.textContent = `Running ${name} layout…`
  running = true
  pause.hidden = false
  pause.textContent = name === 'organic' ? 'Pause' : 'Cancel'
  // Hierarchical layout gives each node a slot as wide as its label, about 7 units a character, and the Boxes style
  // draws the box that size, scaling with zoom. Organic layout's units have no set scale, so there a box fits its label.
  graph.updateEachNodeAttributes((id, { width, height, ...attributes }) =>
    name === 'hierarchical' ? { ...attributes, width: 7 * String(attributes.label ?? id).length + 16, height: 24 } : attributes,
  )
  const started = performance.now()
  let outcome: string
  let took: number | undefined
  try {
    await (name === 'organic' ? layoutOrganic(graph, { signal, ...(benchDataset === null && { duration: LIVE, advanced: forceSettings() }) }) : layoutHierarchical(graph, { signal, advanced }))
    took = performance.now() - started
    outcome = `finished in ${(took / 1000).toFixed(1)} s`
  } catch (error) {
    if (!signal.aborted) console.error(error)
    outcome = signal.aborted ? (name === 'organic' ? 'paused' : 'cancelled') : `failed: ${(error as Error).message}`
  }
  if (run !== controller) return // a newer run owns the status
  status.textContent = `${name[0].toUpperCase()}${name.slice(1)} layout ${outcome}`
  running = false
  // A paused or finished organic layout can be played on from where it stopped; the other has nothing to continue.
  pause.textContent = 'Play'
  pause.hidden = name !== 'organic'
  return took
}

async function load() {
  run?.abort()
  run = undefined // so that the aborted run does not report itself
  view?.destroy()
  dampingBase = 1 + Math.log(dataset.value === 'sigma' ? sigmaModules.nodes.length : Number(dataset.value)) // as ForceAtlas2 infers it
  // `as`, because the types of imported JSON widen "directed" to `string`.
  graph = dataset.value === 'sigma' ? DirectedGraph.from(sigmaModules as SerializedGraph) : toGraph(generate(Number(dataset.value)))
  names.replaceChildren(...graph.mapNodes((id, attributes) => new Option(nodeName(attributes, id))))
  query.value = noMatch.textContent = ''
  // A spiral, so that a hierarchical run, or a cancelled one, does not show every node on one spot.
  let i = 0
  graph.updateEachNodeAttributes((id, attributes) => {
    const radius = Math.sqrt(i)
    const angle = i++ * 2.4
    // The data files keep `kind` alone: a module's id is its path, and the generated ones are `n12`. Both read as labels.
    return { ...attributes, label: id, x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
  })
  view = await mount($('view'), graph, {
    // Read on each redraw, so that switching style needs no new view.
    nodeStyle: (attributes) => styles[style.value].node?.(attributes) ?? {},
    edgeStyle: (attributes) => styles[style.value].edge?.(attributes) ?? {},
    label: `${dataset.selectedOptions[0].text} graph`,
  })
  if (benchDataset === null) runLayout() // the bench runs it itself, to time it
}

// One load at a time. Disabling the switcher instead would take keyboard focus from it.
let loading = Promise.resolve()
const queueLoad = () => (loading = loading.then(load, load))

dataset.addEventListener('change', queueLoad)
layout.addEventListener('change', () => {
  forces.hidden = layout.value !== 'organic'
  runLayout()
})
// With no filter set, this only redraws.
style.addEventListener('change', () => view?.clearFilter())
pause.addEventListener('click', () => (running ? run?.abort() : runLayout()))
query.addEventListener('input', () => (noMatch.textContent = ''))
search.addEventListener('submit', (event) => {
  event.preventDefault()
  const id = findNode(graph, query.value)
  if (id === undefined) {
    // A screen reader may skip a message identical to the last one.
    if (query.value.trim()) noMatch.textContent = noMatch.textContent === 'No match' ? 'No match\u00a0' : 'No match'
    return
  }
  noMatch.textContent = ''
  view?.select([id])
  view?.focusNeighborhood(id)
})
async function runBench() {
  dataset.value = benchDataset || '10000'
  layout.value = params.get('layout') ?? 'organic'
  await queueLoad()
  const result = await bench(view!, $('view'), runLayout)
  if (!result) return
  const { layoutMs, pan, zoom } = result
  const describe = (name: string, { median, p95 }: typeof pan) =>
    `${name} frame time median ${median.toFixed(1)} ms, 95th percentile ${p95.toFixed(1)} ms`
  status.textContent = `Bench: layout ${(layoutMs / 1000).toFixed(2)} s; ${describe('pan', pan)}; ${describe('zoom', zoom)}`
  console.log(JSON.stringify({ dataset: dataset.value, layout: layout.value, nodes: graph.order, edges: graph.size, ...result }))
}

if (benchDataset === null) queueLoad()
else runBench()
