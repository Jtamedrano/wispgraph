# MIT license; elkjs kept, unbundled and isolated behind `wispgraph/hierarchical`

wispgraph is MIT (copyright Jesse Medrano), matching Sigma.js and graphology. Hierarchical layout uses elkjs, which is `EPL-2.0 OR GPL-3.0-or-later`: an app that bundles it must keep elkjs's notices, point to its source, not restrict it under its own license, and publish any changes to elkjs's files. No app code is affected. We accepted that over writing our own layered layout engine because the obligations amount to an attribution entry plus a source link. To keep it contained, elkjs is a plain `dependency` that wispgraph never bundles or modifies, it is imported only from the `wispgraph/hierarchical` subpath (so apps that don't use hierarchical layout never ship it), and that subpath's interface exposes no elkjs types and its named options are wispgraph's own, so another engine can replace it. The one exception is `advanced`, which passes elkjs options through untyped and is documented as engine-specific ([#26](https://github.com/Jtamedrano/wispgraph/issues/26)): a replacement engine would not honor it.

## Considered Options

- **Homegrown layered layout in v1.** Removes EPL entirely, and Sigma's straight edges mean only node placement is needed, but it roughly doubles the v1 budget. Deferred to a later effort; the subpath is where it would plug in.
- **dagre.** MIT, but ruled out earlier in planning.
- **elkjs as an optional peer dependency.** Rejected: the subpath already keeps elkjs out of bundles that don't use it, and a plain dependency keeps installation to one command.
