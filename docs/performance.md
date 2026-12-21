# Performance

Layout time and pan and zoom frame time on the example site's synthetic presets, measured on 7 December 2026. The one target, from [What does v1 promise about large graphs?](https://github.com/Jtamedrano/wispgraph/issues/22), is a median pan and zoom frame time of 33 ms or less on the 10,000-node preset.

**The target is met:** the median is 8.3 ms for panning and for zooming, which is every refresh of a 120 Hz display. It was first missed for zooming, and [fixed](#the-miss-and-the-fix).

Every figure is the range over three runs. All are in milliseconds.

## Pan and zoom

| Preset | Positions from | Pan median | Pan 95th percentile | Pan longest | Zoom median | Zoom 95th percentile | Zoom longest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 nodes, 113 edges | organic | 8.3 | 9.1–9.2 | 9.4 | 8.3 | 9.0–9.3 | 9.3–9.4 |
| 100 nodes, 113 edges | hierarchical | 8.3 | 9.1–9.3 | 9.4–18 | 8.3 | 9.1–9.2 | 9.4–11 |
| 1,000 nodes, 1,274 edges | organic | 8.3 | 9.1–9.2 | 9.3–9.4 | 8.3 | 9.0–9.2 | 9.3–9.4 |
| 1,000 nodes, 1,274 edges | hierarchical | 8.3 | 9.1–9.2 | 9.4 | 8.3 | 9.0–9.3 | 9.3–9.4 |
| 10,000 nodes, 12,992 edges | organic | 8.3 | 9.1–9.2 | 9.4 | 8.3 | 9.1 | 9.4 |
| 10,000 nodes, 12,992 edges | hierarchical | 8.3 | 9.1–9.2 | 25–58 | 8.3 | 9.0–9.3 | 9.4–9.5 |

Labels fade in with zoom between camera ratios of 1 and 0.4, in tenths, and each tenth restyles every node. That is about 100 ms at 10,000 nodes, so on that preset (one run, on the dev server) the zoom median stayed 8.4 ms but the 95th percentile rose to 108.8 ms, as the wheel turned through those ratios (measured with the fade at 1.5 to 0.5). The table above predates the fade.

## Layout

Organic layout runs for its time budget (2,000 ms by default), so its time says nothing about how settled the result is. Hierarchical layout has no budget. Neither has a target.

The longest frame is the worst pause of the page while the layout ran, from starting it to the view showing the result.

| Preset | Organic time | Organic longest frame | Hierarchical time | Hierarchical longest frame |
| --- | --- | --- | --- | --- |
| 100 nodes | 2,001–2,003 | 50–66 | 151–222 | 9–58 |
| 1,000 nodes | 2,007–2,010 | 67–75 | 570–597 | 9–75 |
| 10,000 nodes | 2,053–2,105 | 74–417 | 14,135–16,143 | 258–633 |

- Both layouts run in a Web Worker, and the median frame during them stayed at 8.3 ms.
- At 10,000 nodes, organic layout redraws the graph as positions arrive, and the 95th-percentile frame was 50 ms. The longest pause was 0.4 s in these runs, and 0.6 s in a later set of three. Under hierarchical layout it was 0.6 s.
- Hierarchical layout was run as the example site runs it, with two engine options set through `advanced`. With the defaults it fails at 10,000 nodes ([#40](https://github.com/Jtamedrano/wispgraph/issues/40)).

## The miss and the fix

At 10,000 nodes, zooming first had a median frame of 92 to 100 ms (about 10 frames a second), with a 95th percentile of 100 to 133 ms. Panning had a median of 8.3 ms, with pauses of 91 to 108 ms. These runs used the organic layout.

The cause: Sigma reran the view's styling over every node and edge each time a pan or zoom started or ended, and continuous scrolling starts a new zoom every 50 ms. The view now tells Sigma that its styling depends only on each item's own state. Sigma has no option for this, so `mount` sets two of its private fields. So a style rule is no longer rerun by a pan, zoom, hover, or selection elsewhere: it should style from the attributes it is given. In `src/view.browser.test.ts`, the test "zooming, panning and selecting do not restyle the rest of the graph" fails if a Sigma upgrade breaks that.

## Machine

| | |
| --- | --- |
| Model | MacBook Pro (MacBookPro18,1), Apple M1 Pro, 10 cores, 16 GB |
| System | macOS 26.5.2 |
| Browser | Chromium 159.0.8154.6 (Playwright's build), with a window, no CPU throttling |
| Graphics | ANGLE Metal renderer on the M1 Pro |
| Power | Battery, 32% to 27%, Low Power Mode off |
| Page | 1728×937 CSS pixels (within a pixel between runs) at 2x, on a 120 Hz display |

Other applications were open, as on a normal working day.

## Method

The example site's `?bench` mode, on a production build (`vite build`):

1. Loads the preset and times one layout run.
2. Pans for 5 seconds: the pointer holds the button down and drags round a circle of 200 pixels radius, once a second.
3. Zooms for 5 seconds: one wheel event every frame, as a trackpad scroll sends, turning round past camera ratios 0.5 and 1.5 (the view starts at 1, with the whole graph shown).

Frame times are the gaps between `requestAnimationFrame` callbacks. Pan and zoom are reported apart, so that the smooth one cannot hide the slow one in a shared median.

The pointer and wheel events are scripted in the page, not from a hand on the trackpad. They go through the same Sigma handlers.

## Run it again

```sh
npm run build:example
npx vite preview example
```

Open `http://localhost:4173/?bench` in Chromium and leave the window in front for about 15 seconds. `?bench=100` and `?bench=1000` pick another preset, and `&layout=hierarchical` the other layout. The status line shows the result, and the console has every figure as JSON. Reload to run again.
