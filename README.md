# wispgraph

A TypeScript library for exploring relationship graphs in the browser as node-link views, with layouts, styling, and interaction that stays [smooth to pan and zoom at 10,000 nodes](docs/performance.md).

![1,000 nodes in organic layout, colored by kind](docs/images/demo-organic.png)

![sigma.js module graph in hierarchical layout, focused on the neighborhood of sigma.ts](docs/images/demo-focus.png)

[Live demo](https://jtamedrano.github.io/wispgraph/)

## Quick start

Install wispgraph via npm:

```sh
npm install wispgraph
```

Give the view an element with a width and a height, such as `<div id="graph" style="height: 400px"></div>`, then:

```ts
import { layoutOrganic, mount, toGraph } from "wispgraph";

const graph = toGraph({
  version: 1,
  nodes: [
    { id: "web", kind: "service", metadata: { label: "Web app" } },
    { id: "db", kind: "database", metadata: { label: "Database" } },
  ],
  edges: [{ id: "web-db", source: "web", target: "db" }],
});

const view = await mount(document.getElementById("graph")!, graph, {
  nodeStyle: ({ kind }) => ({
    color: kind === "database" ? "#4d7c0f" : "#0f766e",
    size: 8,
  }),
});
view.on("nodeClick", ({ id }) => view.focusNeighborhood(id));

await layoutOrganic(graph);
```

An `edgeStyle` rule can also return `dash`, so that kinds of edge differ by more than color or width: `true` for a 6px dash and 4px gap, or `[dash, gap]` in pixels. Dimming and hover keep it.

A `nodeStyle` rule can return `template`, the name of a node template, which sets how the node is drawn. Nodes are drawn as in Obsidian's graph, a dot with its label below, unless a template says otherwise. `box` is built in, and draws the label in a box edged in the node's color. A node with positive numeric `width` and `height` attributes, the ones `layoutHierarchical` lays it out by, gets a box that size in graph units, which scales with zoom as the edges do; its label is cut short with an ellipsis to fit, and hidden when the box is too short for a line. Any other node gets a box around its label. Pass `nodeTemplates` to `mount` to add your own, or to replace `default`: each is a function from the node's color, the theme's `backgroundColor`, and its `width` and `height` to Sigma's node display fields, such as `labelPosition` and `backdropVisibility`. A template that returns `shape: 'rectangle'` gets the same sizing and label fitting.

```ts
mount(element, graph, {
  nodeStyle: ({ kind }) => ({ template: kind === 'service' ? 'box' : undefined }),
  nodeTemplates: { default: () => ({ labelPosition: 'right' }) },
})
```

### Hierarchical layout

To place nodes in layers following edge direction, instead of `layoutOrganic`:

```ts
import { layoutHierarchical } from "wispgraph/hierarchical";

await layoutHierarchical(graph, { direction: "right" });
```

It also writes a `route` onto each edge: the points `[x, y]`, in the nodes' coordinates, of an orthogonal path from source to target that keeps clear of the nodes between. A view draws an edge that has a `route` along it, bends and all, and every other edge straight. The route stays where it was laid out when a node moves, and only its two ends follow the nodes, so `layoutOrganic` drops all routes. A route of more than 7 points is drawn straight.

**License note:** wispgraph is [MIT](LICENSE), but importing `wispgraph/hierarchical` ships [elkjs](https://github.com/kieler/elkjs) (EPL-2.0) in your app bundle. Your app must keep elkjs's notice and link its source. See [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) for the details. An app that doesn't import this subpath doesn't ship elkjs.

## Architecture

```text
GraphData (JSON) ── toGraph ──▶ graphology graph ── mount ──▶ view (Sigma.js)
                 ◀─ fromGraph ──   ▲
                                   └── layouts write x/y onto the nodes
```

- **Graph model.** `GraphData` is the versioned JSON form of a graph. `toGraph` validates it and builds a graphology graph, and `fromGraph` turns one back. `matchNodes` and `neighborhood` query the graph without a view.
- **Layouts.** `layoutOrganic` (ForceAtlas2) and `layoutHierarchical` (elkjs) each take the graph and write positions onto its nodes (`layoutHierarchical` also writes a `route` onto its edges, which `fromGraph` exports as edge metadata). In a browser they run in a Web Worker.
- **View.** `mount` draws the graph with Sigma.js and redraws as the graph changes. The view adds events, selection, filtering, neighborhood focus, style rules, and [keyboard and screen reader support](docs/accessibility.md).

The terms used here are defined in [`GLOSSARY.md`](GLOSSARY.md).

## Design decisions

### Sigma.js and graphology

wispgraph is a small API over these two, not a new rendering engine: graphology holds the graph and Sigma.js draws it. Both are MIT, like wispgraph.

The graph you pass around is a plain graphology graph, not a wispgraph class. Layouts write positions onto it, the view redraws as it changes, and an app can use graphology's own methods on it. Sigma.js stays behind the view, whose events, selection, and filtering are wispgraph's own. The cost is that wispgraph takes on a simple drawing model: nodes are circles or boxes, edges are straight lines (or follow a hierarchical layout's `route`), and there are no nested boxes.

### ForceAtlas2 and elkjs

ForceAtlas2, from the graphology project, gives organic layout. In a browser it runs in a Web Worker for a set time, so the view shows the nodes settling. A time budget is simple and always ends, but does not promise that the layout has settled.

elkjs gives hierarchical layout, and is the one dependency here that isn't MIT. Writing a layered layout instead would have roughly doubled the work of v1, and dagre was ruled out, so the license is contained: elkjs is imported only from `wispgraph/hierarchical`, and wispgraph neither bundles nor modifies it. The subpath exposes no elkjs types, so another engine could replace it, though settings passed through `advanced` would not carry over ([ADR 0001](docs/adr/0001-mit-license-elkjs-isolated.md)). Node positions and edge routes are taken from it: every node goes in as a box (a `nodeSize` square, or its own `width` and `height` attributes), and each edge's orthogonal route comes back as its `route`.

### Performance

There is one target: a median frame of 33 ms or less while panning and zooming 10,000 nodes. Layout times are measured and published, but have no target.

Zooming first missed it, at 92 to 100 ms a frame, because Sigma restyled every node and edge each time a pan or zoom started or ended. Telling Sigma that an item's style depends only on its own state brought the median to 8.3 ms. Sigma has no option for this, so `mount` sets two of its private fields. That is fragile, so a test fails if a Sigma upgrade breaks it. It also asks something of apps: a style rule should style only from the attributes it is given. The [performance note](docs/performance.md) has every figure.

### Public API

The API is small: convert to and from JSON, lay out, mount a view, and query the graph.

- **Events have wispgraph's names** (`nodeClick`, `selectionChange`, `cameraChange`, and so on), so an app doesn't depend on Sigma's.
- **The view owns the selection**, and only nodes can be selected.
- **There is one filter at a time**, which dims or hides. Combining conditions is the predicate's job.
- **A click never starts a focus.** An app connects `nodeClick` to `focusNeighborhood` if it wants that.
- **Both layouts work the same way:** each returns a Promise, takes an `AbortSignal`, and has an `advanced` option for engine settings that are not part of wispgraph's API.

## Limitations

- wispgraph is a node-link graph library, not a diagram or workflow editor. It has no editing, nested nodes, or diagram types such as flowcharts or BPMN.
- A route is drawn in 8 legs, so one of more than 7 points draws straight and may cross nodes. Dashes along a route are a little uneven at its bends.
- Hierarchical layout took 14 to 16 seconds on 10,000 nodes and 12,992 edges, against 0.6 seconds on 1,000 nodes ([measurements](docs/performance.md)). The page paused for up to 0.6 seconds during the longer run.
- With its default options, hierarchical layout [fails on that 10,000-node graph](https://github.com/Jtamedrano/wispgraph/issues/40) in Chromium with a stack overflow. The time above was measured with these two engine options, which may also change how a graph is laid out:

  ```ts
  await layoutHierarchical(graph, {
    advanced: {
      "elk.separateConnectedComponents": "false",
      "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE",
    },
  });
  ```

- In a browser, organic layout runs for a fixed time (2 seconds by default), not until it has settled.
- A style rule is rerun for an item only when the view redraws that item, so it should style from the attributes it is given.
- Performance was measured on one laptop (Apple M1 Pro), in Chromium only, on synthetic graphs.
- Keyboard users can pan, zoom, reset, and clear, but can't move between nodes; an app needs its own way to pick one, such as the demo's search box. There is no list or table alternative to the drawing, and no screen reader has been tried yet.
- Only nodes can be selected, not edges.
