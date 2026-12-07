# Third-party notices

wispgraph is MIT licensed. It depends on the packages below and bundles none of them.

| Package | License | Source |
| --- | --- | --- |
| [elkjs](https://github.com/kieler/elkjs) | `EPL-2.0 OR GPL-3.0-or-later` | https://github.com/kieler/elkjs |
| [Sigma.js](https://www.sigmajs.org) | MIT | https://github.com/jacomyal/sigma.js |
| [graphology](https://graphology.github.io) | MIT | https://github.com/graphology/graphology |

elkjs is used unmodified, and only by `wispgraph/hierarchical`. An app that does not import that subpath does not ship elkjs. An app that does must keep elkjs's notices, point to its source, not restrict it under the app's own license, and publish any changes to elkjs's files. See [ADR 0001](docs/adr/0001-mit-license-elkjs-isolated.md).

elkjs is Copyright (c) 2017, 2021 Kiel University and others.

The [demo site](https://jtamedrano.github.io/wispgraph/) is an app, so it does bundle these packages. It publishes their license texts in [licenses.txt](https://jtamedrano.github.io/wispgraph/licenses.txt).
