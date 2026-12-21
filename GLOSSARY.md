# wispgraph

A library for exploring relationship graphs in the browser as node-link views.

## Language

**GraphData**:
The versioned JSON form of one graph: nodes, and directed edges that each have an id. Fields it does not define are rejected.
_Avoid_: Schema, document, payload

**Kind**:
An optional string naming what sort of thing a node or edge is.
_Avoid_: Type, category

**Metadata**:
The app's own JSON values on a node or edge, plus a node's position once it has one. `kind` is reserved, and so is an edge's `route`, which layouts write and clear. Empty metadata is the same as none.
_Avoid_: Props, data

**Layout**:
Giving every node of a graph a position.
_Avoid_: Arrangement, positioning

**Organic layout**:
A layout shaped by the connections: linked nodes pull together and nodes push each other apart. Nodes that already have a position start from it.
_Avoid_: Force layout, force-directed layout

**Hierarchical layout**:
A layout that places nodes in layers following edge direction, and gives each edge a route. Existing positions are overwritten.
_Avoid_: Layered layout, tree layout, DAG layout

**Route**:
The points of an orthogonal path from an edge's source to its target, kept as the edge's `route` by hierarchical layout, so that the edge goes around the nodes in between. A view draws an edge that has one along it.
_Avoid_: Path, bend points, waypoints

**View**:
A mounted, interactive rendering of one graph in a page element.
_Avoid_: Canvas, renderer, widget

**Style rule**:
A rule of the app's that gives nodes or edges a color or size, edges a dash, and nodes a node template, from their kind or attributes. Hover, selection, and dimming are drawn over it, and keep an edge's dash.
_Avoid_: Theme (the colors for those three states), mapping

**Node template**:
How a view draws a node: where its label goes and whether a box backs it. The app supplies them by name when it mounts a view, and a style rule picks one. The built-in `default` is Obsidian's, a dot with its label below; `box` draws the label in a box: the node's `width` × `height` in graph units when it has both, else the label's own size.
_Avoid_: Node renderer, shape, node type

**Theme**:
The colors a view draws dimmed, hovered, and selected items in, and the background color that boxes are filled to match.
_Avoid_: Palette, skin

**Selection**:
The set of nodes the user or the app has picked in a view. Edges are never selected.
_Avoid_: Active nodes, picked nodes

**Filter**:
A single rule over nodes that marks the nodes it rejects, and their edges, as dimmed or hidden. Applying a new filter replaces the old one.
_Avoid_: Query, search

**Neighborhood**:
A node plus every node within a given number of hops of it, and the edges between them.
_Avoid_: Ego network, subgraph

**Focus**:
The state where one node's neighborhood is emphasized and everything outside it is dimmed.
_Avoid_: Zoom, isolate, spotlight

**Dimmed**:
Drawn faded toward the background while staying visible and interactive.
_Avoid_: Greyed out, faded, muted

**Hidden**:
Not drawn and not interactive. A hidden node cannot be selected or focused.
_Avoid_: Removed, invisible
