# wispgraph

A TypeScript library for exploring relationship graphs in the browser as node-link views, with layouts, styling, and interaction that stays [smooth to pan and zoom at 10,000 nodes](docs/performance.md).

![1,000 nodes in organic layout, colored by kind](docs/images/demo-organic.png)

![sigma.js module graph in hierarchical layout, focused on the neighborhood of sigma.ts](docs/images/demo-focus.png)

[Live demo](https://jtamedrano.github.io/wispgraph/)

## Quick start

wispgraph isn't published to npm. Install the tarball of a GitHub release:

```sh
npm install https://github.com/Jtamedrano/wispgraph/releases/download/v1.0.0/wispgraph-1.0.0.tgz
```

Give the view an element with a width and a height, such as `<div id="graph" style="height: 400px"></div>`, then:

```ts
import { layoutOrganic, mount, toGraph } from 'wispgraph'

const graph = toGraph({
  version: 1,
  nodes: [
    { id: 'web', kind: 'service', metadata: { label: 'Web app' } },
    { id: 'db', kind: 'database', metadata: { label: 'Database' } },
  ],
  edges: [{ id: 'web-db', source: 'web', target: 'db' }],
})

const view = await mount(document.getElementById('graph')!, graph, {
  nodeStyle: ({ kind }) => ({ color: kind === 'database' ? '#4d7c0f' : '#0f766e', size: 8 }),
})
view.on('nodeClick', ({ id }) => view.focusNeighborhood(id))

await layoutOrganic(graph)
```

### Hierarchical layout

To place nodes in layers following edge direction, instead of `layoutOrganic`:

```ts
import { layoutHierarchical } from 'wispgraph/hierarchical'

await layoutHierarchical(graph, { direction: 'right' })
```

**License note:** wispgraph is [MIT](LICENSE), but importing `wispgraph/hierarchical` ships [elkjs](https://github.com/kieler/elkjs) (EPL-2.0) in your app bundle. Your app must keep elkjs's notice and link its source. See [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) for the details. An app that doesn't import this subpath doesn't ship elkjs.

## Architecture

```text
GraphData (JSON) ── toGraph ──▶ graphology graph ── mount ──▶ view (Sigma.js)
                 ◀─ fromGraph ──   ▲
                                   └── layouts write x/y onto the nodes
```

- **Graph model.** `GraphData` is the versioned JSON form of a graph. `toGraph` validates it and builds a graphology graph, and `fromGraph` turns one back. `matchNodes` and `neighborhood` query the graph without a view.
- **Layouts.** `layoutOrganic` (ForceAtlas2) and `layoutHierarchical` (elkjs) each take the graph and write positions onto its nodes. In a browser they run in a Web Worker.
- **View.** `mount` draws the graph with Sigma.js and redraws as the graph changes. The view adds events, selection, filtering, neighborhood focus, style rules, and [keyboard and screen reader support](docs/accessibility.md).

The terms used here are defined in [`GLOSSARY.md`](GLOSSARY.md).

## Design decisions

### Sigma.js and graphology

_To be written by Jesse._

<!-- Facts to draw on: wispgraph is a small API over these two, not a new rendering engine. Both are MIT. -->

### ForceAtlas2 and elkjs

_To be written by Jesse._

<!-- Facts to draw on: docs/adr/0001-mit-license-elkjs-isolated.md (EPL accepted over a homegrown hierarchical layout; dagre ruled out).
     Hierarchical node sizes and edge routes: https://github.com/Jtamedrano/wispgraph/issues/26 -->

### Performance

_To be written by Jesse._

<!-- Facts to draw on: docs/performance.md (target of 33 ms median frame at 10,000 nodes; the zoom miss at about 100 ms, its cause,
     and the fix that sets two private Sigma fields, guarded by a test). -->

### Public API

_To be written by Jesse._

<!-- Facts to draw on: wispgraph-named events, a node-only selection the view owns, one dim-or-hide filter
     (https://github.com/Jtamedrano/wispgraph/issues/16); both layouts are a Promise with an AbortSignal and an `advanced` escape hatch. -->

## Limitations

- wispgraph is a node-link graph library, not a diagram or workflow editor. It has no editing, nested nodes, or diagram types such as flowcharts or BPMN.
- Hierarchical layout draws edges straight, so they may cross nodes.
- Hierarchical layout took 14 to 16 seconds on 10,000 nodes and 12,992 edges, against 0.6 seconds on 1,000 nodes ([measurements](docs/performance.md)). The page paused for up to 0.6 seconds during the longer run.
- With its default options, hierarchical layout [fails on that 10,000-node graph](https://github.com/Jtamedrano/wispgraph/issues/40) in Chromium with a stack overflow. The time above was measured with these two engine options, which may also change how a graph is laid out:

  ```ts
  await layoutHierarchical(graph, {
    advanced: {
      'elk.separateConnectedComponents': 'false',
      'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
    },
  })
  ```

- In a browser, organic layout runs for a fixed time (2 seconds by default), not until it has settled.
- A style rule is rerun for an item only when the view redraws that item, so it should style from the attributes it is given.
- Performance was measured on one laptop (Apple M1 Pro), in Chromium only, on synthetic graphs.
- Keyboard users can pan, zoom, reset, and clear, but can't move between nodes; an app needs its own way to pick one, such as the demo's search box. There is no list or table alternative to the drawing, and no screen reader has been tried yet.
- Only nodes can be selected, not edges.
