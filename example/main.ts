import { layoutOrganic, mount, toGraph, type StyleRule, type View } from 'wispgraph'
import { layoutHierarchical } from 'wispgraph/hierarchical'
import { generate } from './generate.js'

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const dataset = $<HTMLSelectElement>('dataset')
const layout = $<HTMLSelectElement>('layout')
const style = $<HTMLSelectElement>('style')
const cancel = $<HTMLButtonElement>('cancel')
const status = $('status')

// None of these colors is a theme color, so hover and selection stand out.
const kindColors: Record<string, string> = {
  service: '#0f766e',
  library: '#7e22ce',
  database: '#4d7c0f',
  job: '#be185d',
  calls: '#9ca3af',
  reads: '#d6a56c',
}
const styles: Record<string, { node?: StyleRule; edge?: StyleRule }> = {
  kind: {
    node: ({ kind }) => ({ color: kindColors[kind], size: 4 }),
    edge: ({ kind }) => ({ color: kindColors[kind] }),
  },
  weight: {
    node: ({ weight }) => ({ color: '#475569', size: 1 + weight * 0.7 }),
  },
  plain: {},
}

// elkjs's default strategies overflow the worker's call stack on the 10,000-node preset.
const advanced = {
  'elk.separateConnectedComponents': 'false',
  'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
}

let graph: ReturnType<typeof toGraph>
let view: View | undefined
let run: AbortController | undefined

async function runLayout() {
  run?.abort()
  const controller = (run = new AbortController())
  const { signal } = controller
  const name = layout.value
  status.textContent = `Running ${name} layout…`
  cancel.hidden = false
  const started = performance.now()
  let outcome: string
  try {
    await (name === 'organic' ? layoutOrganic(graph, { signal }) : layoutHierarchical(graph, { signal, advanced }))
    outcome = `finished in ${((performance.now() - started) / 1000).toFixed(1)} s`
  } catch (error) {
    if (!signal.aborted) console.error(error)
    outcome = signal.aborted ? 'cancelled' : `failed: ${(error as Error).message}`
  }
  if (run !== controller) return // a newer run owns the status
  status.textContent = `${name[0].toUpperCase()}${name.slice(1)} layout ${outcome}`
  cancel.hidden = true
}

async function load() {
  // Until the view is mounted, so that two loads cannot overlap.
  dataset.disabled = layout.disabled = true
  run?.abort()
  view?.destroy()
  graph = toGraph(generate(Number(dataset.value)))
  view = await mount($('view'), graph, {
    // Read on each redraw, so that switching style needs no new view.
    nodeStyle: (attributes) => styles[style.value].node?.(attributes) ?? {},
    edgeStyle: (attributes) => styles[style.value].edge?.(attributes) ?? {},
    label: `${dataset.selectedOptions[0].text} graph`,
  })
  dataset.disabled = layout.disabled = false
  await runLayout()
}

dataset.addEventListener('change', load)
layout.addEventListener('change', runLayout)
// With no filter set, this only redraws.
style.addEventListener('change', () => view?.clearFilter())
cancel.addEventListener('click', () => run?.abort())
load()
