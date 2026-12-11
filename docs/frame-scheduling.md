---
title: Frame scheduling lab
aside: false
description: Run the same TypeScript scene through App, Live and drawView and inspect every sampled frame.
---

<script setup>
import FrameComparison from './.vitepress/theme/FrameComparison.vue'
</script>

# Frame scheduling lab

When a signal stays red for half a second, how many times should a terminal draw it? Run one scene through seven rendering policies. Each row uses the library’s own renderer; a controlled clock makes the results repeatable. Replay the two-second recording, advance one frame at a time, or scrub to compare what each viewer would see.

<FrameComparison />

## Read the differences

**A hold has a deadline.** Start with *Held signal* and compare adaptive App with animation-only Live. Both sample the initial red signal, can sleep until amber, and can retire their wake once green settles. App owns a terminal and its input. Live owns a region of a console that can still print above it. Identical sample times here are meaningful: those different owners use the same frame-validity contract.

**A rate limits sampling.** Switch to *Continuous sweep*. The scanner’s position depends on timeline time. Doubling the rate gives it more positions along the same journey. A manual App shows its initial frame until the deliberate refresh at 1.55 s. Offscreen rendering takes three independent snapshots at the caller’s timestamps. Its log includes the validity deadline returned by `drawView`. A deadline equal to the sample time means the scene is moving continuously.

**Polling buys freshness for outside state.** Under *Silent edit*, the label changes at 0.60 s. The existing scene advertised an indefinite hold, so adaptive hosts have no reason to wake. Polling Live observes the revision on its next poll. At 1.55 s, the experiment calls `App.refresh()` or `Live.update(view)` three times in one turn. An adaptive or manual App and animation-only Live each request a presentation. Polling Live can keep its existing poll. The file sink writes the final label when Live stops.

**A model tick has a different job from a repaint.** In *Busy host*, the experiment holds back delivery for 700 ms while time advances. Select the `onTick` row and read its model-step column alongside the scanner. The first frame after the gap samples the scanner at the new time and advances the model once. A simulation that needs to integrate the entire elapsed interval can use the supplied timestamp. Offline samples still include 1 s because the caller can render a historical instant.

## Terminal deadlines and display opportunities

Choose *Held signal* at 4 fps, select adaptive App, and switch between the two clocks. The terminal delivers the amber boundary at 0.630 s. On the modeled 60 Hz display, that boundary falls between two refreshes. The first eligible display timestamp is approximately 0.633 s. Over a long hold, the host can sleep on a timer before asking for presentation. A browser callback whose timestamp precedes the deadline leaves the old frame valid.

The display clock in the lab models a regular 60 Hz grid. A real browser supplies its own `requestAnimationFrame` timestamps and may delay callbacks. The replay slider only changes which recorded samples you inspect. The experiment counts scene samples, not wall-clock performance, terminal writes, or monitor refreshes.

For implementation details, see [App’s clock and frame rate](/app#animating-at-a-frame-rate), [Live’s refresh modes](/live#auto-refresh), and [animation validity](/animation).
