# Accessibility

What a view does for keyboard and screen reader users and for people who ask for less motion, with the proof of each. The scope was settled in [What is the keyboard and accessibility scope?](https://github.com/Jtamedrano/wispgraph/issues/23).

`npm test` runs every test named here. Test files are in `src/`.

## Keyboard

The view container has `tabindex="0"` and shows the browser's focus ring. Keys act only while the container itself has keyboard focus, never page-wide, and cannot be remapped.

| Behavior | Proof, in `view-a11y.browser.test.ts` |
| --- | --- |
| Tab reaches the view, which shows a focus ring | "Tab reaches the view, which shows a focus ring" |
| Arrow keys pan, `+` and `-` zoom | "arrow keys pan, and + and - zoom" |
| `0` resets the camera | "0 animates the camera back to where it started" |
| `Escape` clears the neighborhood focus, then the selection | "Escape clears the focus, then the selection" |
| Never page-wide; browser shortcuts are left alone | "keys do nothing unless the view itself has focus, and browser shortcuts are left alone" |

## Screen readers

| Behavior | Proof, in `view-a11y.browser.test.ts` |
| --- | --- |
| The container has `role="application"`, `aria-roledescription="graph"`, and an `aria-label` from the `label` option (default "Graph") | "the container is a named application for screen readers, until the view is destroyed" |
| A visually hidden live region announces "Selected: <label>" (the id for a node without a label), "<n> nodes selected", and "Selection cleared" | "a hidden live region announces selection changes" |
| A message that repeats the last one is made to differ, so that it is read again | "a message that repeats the last one differs by a no-break space, so that it is read again" |

The role is `application`, not the `group` first decided in #23, so that the keys above reach the view: NVDA stays in browse mode on a focused `group` and keeps the arrow keys for itself. This comes from reading NVDA's [`browseMode.py`](https://github.com/nvaccess/nvda/blob/master/source/browseMode.py); no screen reader has been tried yet.

There is no alternative node list or table in v1.

## Reduced motion

Views and organic layout follow `prefers-reduced-motion: reduce` on their own. There is no option to override it.

| Behavior | Proof |
| --- | --- |
| The focus fit and the camera reset jump | `view-a11y.browser.test.ts`: "with reduced motion, the focus fit and the reset jump" |
| Organic layout writes positions once, at the end of the run | `organic-layout.browser.test.ts`: "with reduced motion, positions are written once, at the end" |

Organic layout checks the setting as a run starts. With reduced motion, nodes and edges added or removed during the run do not shape the layout, and an added node is given a position but not laid out.

Zooming with the wheel or a pinch, and the glide after a drag, are Sigma's and stay as they are.

## Contrast

The default `selectionColor` and `highlightColor` have at least 3:1 contrast against the default, white, background. A selected node also shows its label on a backing, so selection is not color alone. Dimmed items are exempt.

Proof: `view-style.test.ts`: "the default selection and highlight colors have 3:1 contrast on the default, white, background" and "a selected node is not shown by color alone".

## Not in v1

Tabbing through nodes, arrow-key moves between neighbors, and a library search API.

Keyboard users reach a node through the demo's search box, which belongs to [Example site and synthetic presets](https://github.com/Jtamedrano/wispgraph/issues/9) and is not built yet. Demo step, once it is: type a node's label in the search box and press Enter; the node is selected and its neighborhood focused.
