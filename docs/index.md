---
layout: home
markdownStyles: false
hero:
  name: rich-js
  text: A terminal UI, drawn in TypeScript.
  tagline: Compose Rich-style text, tables and widgets into a live interface. Run it in a terminal or try it here in your browser.
  actions:
    - theme: brand
      text: Get started
      link: /introduction
    - theme: alt
      text: Open the frame lab
      link: /frame-scheduling
---

<script setup>
import { withBase } from 'vitepress'
import { data as traces } from './index.data.ts'
</script>

<section class="home-work" aria-labelledby="home-work-title">
  <h2 id="home-work-title">Inside the renderer</h2>
  <a class="frame-feature" :href="withBase('/frame-scheduling')">
    <div>
      <h3>Frame scheduling lab</h3>
      <p>One signal, seven ways to draw it. Scrub through the frames to see when a host sleeps, polls, or waits for the display.</p>
      <span class="home-link">Compare the frames →</span>
    </div>
    <div class="trace-preview" aria-label="Frame samples during the two-second held signal experiment">
      <div v-for="trace in traces" :key="trace.name" class="mini-row">
        <span>{{ trace.name }}</span>
        <div class="mini-track" :aria-label="trace.samples.length + ' frames'"><i v-for="(x,i) in trace.samples" :key="i" :style="{left: x*100+'%'}"/></div>
      </div>
      <div class="mini-time"><span>0 s</span><span>1 s</span><span>2 s</span></div>
    </div>
  </a>
  <div class="home-studies">
    <a :href="withBase('/effects-playground#tide')"><h3>Layered color effects</h3><p>Watch Tide wash across a strip, Ember glow from below, and Dapple scatter light. Edit their curves while they play.</p><span class="home-link">Open the effects playground →</span></a>
    <a :href="withBase('/demos/themes-and-color-studio')"><h3>Themes and palettes</h3><p>See the bundled themes side by side. Follow a color through OKLCH adjustment and see which text stays readable on its ground.</p><span class="home-link">Visit the color studio →</span></a>
    <a :href="withBase('/demos/animation-playground')"><h3>Playback controls</h3><p>Pause a gallery of animations on one frame. Reverse time, scrub the timeline, and compare full and reduced motion.</p><span class="home-link">Try the animation controls →</span></a>
  </div>
  <nav class="home-reference" aria-label="Library reference">
    <strong>Build with rich-js</strong>
    <a :href="withBase('/demos/')">All demos</a>
    <a :href="withBase('/console')">Console API</a>
    <a :href="withBase('/tables')">Tables</a>
    <a :href="withBase('/progress')">Progress</a>
    <a :href="withBase('/widgets')">Widgets</a>
    <a :href="withBase('/protocol')">Render protocol</a>
  </nav>
</section>
