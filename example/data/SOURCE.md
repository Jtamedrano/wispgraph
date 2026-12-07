# sigma-modules.json

The module import graph of Sigma.js's main package, `packages/sigma/src`. An edge goes from a module to one it imports, type-only imports included. Test files are left out. A node's `kind` is its top-level folder under `src/`, or `root` for a file directly in it.

- Repository: https://github.com/jacomyal/sigma.js
- Release tag: `sigma@4.0.6`
- License: MIT
- Copyright: "Copyright (C) 2012-2026, Alexis Jacomy, Guillaume Plique, Benoît Simard https://www.sigmajs.org"

## Commands

Run once, with an empty directory as the working directory. Nothing in this repository runs them.

```sh
git clone --depth 1 --branch sigma@4.0.6 https://github.com/jacomyal/sigma.js
cd sigma.js/packages/sigma
npx --yes -p dependency-cruiser@18.9.0 -p typescript@5.9.3 depcruise \
  --no-config --ts-pre-compilation-deps \
  --include-only '^src/' --exclude '(\.test(-d)?|_test-helpers)\.ts$' \
  --output-type json src > ../../../deps.json
cd ../../..
jq 'def id: ltrimstr("src/");
{
  options: { type: "directed", multi: false, allowSelfLoops: false },
  attributes: {},
  nodes: [.modules[].source | id | { key: ., attributes: { kind: (if contains("/") then split("/")[0] else "root" end) } }] | sort_by(.key),
  edges: [.modules[] | (.source | id) as $source | .dependencies[] | { source: $source, target: (.resolved | id) }] | unique
}' deps.json > sigma-modules.json
```
