---
title: It started with a status line
description: Follow rich-js from a Claude Code status line to a WebKit window. Switch a live cc-candybar session between xterm.js and the DOM.
aside: false
---

<script>
import CandybarSession from './.vitepress/theme/CandybarSession.vue'
export default { components: { CandybarSession } }
</script>

# It started with a status line

I ported [Python Rich](./python-rich) to TypeScript for one project. I wanted to build [cc-candybar](https://github.com/promptctl/cc-candybar), a status line for Claude Code. Almost everything I’ve added to rich-js since then has grown out of something I needed the bar to do.

**Try a session.** Claude is fixing a flaky cache test. Press **Play**, then switch between **xterm.js** and **Direct DOM**. Hover to explore the bar. Select a region to pause and see how rich-js draws it.

<CandybarSession />

The demo loads [cc-candybar’s browser build](https://github.com/promptctl/cc-candybar/blob/947c76fcb0feb5ce2ac22c4de3c03033980ff9d4/main/transport.js) from jsDelivr. The daemon runs in a browser worker with a [simulated repository and session](https://github.com/promptctl/cc-candybar/blob/main/site/scenario.ts). It never reads your Claude history. Here, selecting a segment inspects it. [Open the full cc-candybar demo](https://promptctl.github.io/cc-candybar/main/) to operate the menus and change themes.

## An arrow that needs two neighbors

Look at the little triangle between the directory and the branch. It looks like the pointed end of one solid shape. In a terminal it’s a single character. Its foreground comes from the block on its left, and its background comes from the block on its right.

Now narrow the bar. If the branch wraps, those two blocks are no longer neighbors. A separator that belonged to the directory would still carry the branch’s color. That’s why a [Strip](./strip) asks the two items at each boundary how to draw the join, including the ends of a row.

**Make your own.** Edit the branch name, swap the two backgrounds, or remove the middle item. The arrows follow the new neighbors.

```typescript
import { Console, RichText, SEPARATOR_STYLES, Strip, Style } from "@promptctl/rich-js";

const console = new Console();
const badge = (label: string, color: string) =>
  new RichText(` ${label} `, { style: Style.parse(`#17182b on ${color}`), end: "", noWrap: true });

console.print(new Strip([
  badge("~/code/tidepool", "#8fb6ff"),
  badge("fix-cache-timer", "#c9b5ff"),
  badge("3 tests passed", "#62dfbb"),
], SEPARATOR_STYLES.powerline));
```

In a real project, pass the branch and test result you already have into `badge`. The application owns those values. The library handles the joins, text measurement and styling. When you need the bar to wrap as a unit, use `FlexStrip`.

## How the bar changed with rich-js

Follow a version number to the rich-js source at that release. Each entry links to the change that put it to work in cc-candybar.

<div class="bar-history">

- [**0.4.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.4.0) <strong id="rich-0-4-0">Styles survived a resize.</strong> A branch name, its flags and the disclosure arrow could each have their own style inside one `RichText`. [The bar switched to RichText cells](https://github.com/promptctl/cc-candybar/pull/36), so truncating, aligning or padding a cell kept those spans.
- [**0.8.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.8.0) <strong id="rich-0-8-0">Warnings followed the theme.</strong> The `ramp` template function turns a number into a color between named stops. [Usage and burn-rate indicators](https://github.com/promptctl/cc-candybar/pull/222) could now change their warning colors with the theme. Select the five-hour usage meter and step to event 25 to see the warning.
- [**0.11.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.11.0) <strong id="rich-0-11-0">A link could cross a line break.</strong> rich-js gave terminal hyperlinks an ID derived from the URL. [The bar adopted it](https://github.com/promptctl/cc-candybar/pull/232) so terminals that support OSC 8 IDs can highlight the whole action even when its text wraps or changes color.
- [**0.16.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.16.0) <strong id="rich-0-16-0">Both ends of a row got a shape.</strong> Explicit start and end caps let [each Powerline row open in its first item’s color](https://github.com/promptctl/cc-candybar/pull/244). Narrow the demo and inspect the first arrow on a newly wrapped row.
- [**0.22.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.22.0) **Effects got a common interface.** The bar [adopted the catalogue](https://github.com/promptctl/cc-candybar/pull/327), then [let individual placements choose an effect](https://github.com/promptctl/cc-candybar/pull/332) with 0.23.0. Try tuning the [effect curves](./effects-playground).
- [**0.25.1**](https://github.com/brandon-fryslie/rich-js/tree/v0.25.1) **Arrows stayed visible during motion.** When adjacent colors meet mid-animation, an arrow can disappear into its background. rich-js recalculated joins from the animated edges and adjusted the contrast. [cc-candybar tested for a distinct arrow at every join](https://github.com/promptctl/cc-candybar/pull/496).
- [**0.26.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.26.0) **Position set the pace.** Two items with the same background could move through the color wheel at different rates. [The bar picked this up with 0.27.0](https://github.com/promptctl/cc-candybar/pull/528).
- [**0.30.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.30.0) **Visible motion determined when to draw.** In [the bar’s 0.30 migration](https://github.com/promptctl/cc-candybar/pull/1011), the renderer used the earliest validity deadline reported by the visible output. An animation that gets cropped away shouldn’t keep waking an otherwise still bar. [Compare frame schedules](./frame-scheduling).
- [**0.33.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.33.0) **A theme could describe a relationship.** A segment could request `primary-complement` and keep the relationship when the user switched themes. [The bar made those names available to templates and segment colors](https://github.com/promptctl/cc-candybar/pull/1053).
- [**0.35.0**](https://github.com/brandon-fryslie/rich-js/tree/v0.35.0) **The layout could stay put while the colors moved.** Immutable `RichText` made it possible for [cc-candybar to reuse rows it had already fitted](https://github.com/promptctl/cc-candybar/pull/1060). A new animation frame needn’t measure the same branch name again.
- [**0.35.2**](https://github.com/brandon-fryslie/rich-js/tree/v0.35.2) **WebKit could paint motion locally.** The release reduced repeated color conversions in layered effects. [The window integration](https://github.com/promptctl/cc-candybar/pull/1067) used this version as a reference for sampling effects while keeping glyphs and click targets in place.

</div>

## Beyond the terminal

A terminal wants a stream of bytes. A browser can also work directly with the text and colors that produced them. The useful decision in cc-candybar was to [keep each draw as a frame](https://github.com/promptctl/cc-candybar/pull/550), made of rows of styled text runs.

Select **Context window** above, expand **Inspect the encoding** and switch renderers. The selected region stays put. Here’s what changes under it.

- **xterm.js** receives ANSI. The demo makes a rich-js `Segment` for each run, then calls `segmentsToString`. The terminal emulator interprets the color codes and places the characters in cells.
- **Direct DOM** receives the same runs. Each one becomes a `span` with text and CSS colors. You can inspect those elements in the browser’s developer tools. The DOM path needs no terminal emulator.

In the native app, cc-candybar went further. Its [window engine](https://github.com/promptctl/cc-candybar/blob/main/src/window-app/engine.tsx) runs the renderer inside WebKit. That lets a [local paint pass](https://github.com/promptctl/cc-candybar/blob/main/src/window-app/paint.ts) update the bar without sending every animation frame across the process boundary. The demo above uses your browser to show the two ways of presenting a frame. The native window and its engine belong to cc-candybar.

## Use the parts you need

Already have a CLI? Start with the strip above for a build summary. To make its values configurable, [bind your data to a template](./template-bindings). If users need to explore the results, [turn a report into a keyboard-driven inspector](./request-logs). You can keep the same data and decide separately how each output should look.
