# wispgraph

A library for exploring relationship graphs in the browser as node-link views.

## Language

**GraphData**:
The versioned JSON form of one graph: nodes, and directed edges that each have an id. Fields it does not define are rejected.
_Avoid_: Schema, document, payload

**Kind**:
An optional string naming what type of thing a node or edge is.
_Avoid_: Type, category

**Metadata**:
The app's own values on a node or edge. Each key becomes a graph attribute, so `kind` is not allowed as a key. Empty metadata is the same as none.
_Avoid_: Props, data

**View**:
A mounted, interactive rendering of one graph in a page element.
_Avoid_: Canvas, renderer, widget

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
