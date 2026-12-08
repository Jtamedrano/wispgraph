// What a consumer's app does, from the installed package.
import { layoutOrganic, mount, toGraph } from 'wispgraph'
import { layoutHierarchical } from 'wispgraph/hierarchical'

export async function start(container: HTMLElement) {
  const graph = toGraph({
    version: 1,
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [{ id: 'ab', source: 'a', target: 'b' }],
  })
  const view = await mount(container, graph)
  await layoutOrganic(graph, { duration: 200 })
  await layoutHierarchical(graph)
  return { graph, view }
}

const container = document.getElementById('graph')
if (container) void start(container)
