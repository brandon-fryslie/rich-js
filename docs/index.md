---
layout: home
markdownStyles: false
hero:
  text: Build terminal tools in TypeScript.
  tagline: Turn a script into a report, a live dashboard or an interactive app. Start with one print call.
  actions:
    - theme: brand
      text: Get started →
      link: /introduction
    - theme: alt
      text: Explore demos
      link: /demos/
---

<script setup>
import { withBase } from 'vitepress'
import ToolShelf from './.vitepress/theme/ToolShelf.vue'
import { data as traces } from './index.data.ts'
</script>

<section class="home-work" aria-labelledby="home-work-title">
  <div class="section-intro">
    <div><p class="eyebrow">Ready to run</p><h2 id="home-work-title">Take a tool into your project</h2></div>
    <a class="home-link" :href="withBase('/demos/')">All demos →</a>
  </div>
  <ToolShelf />
  <p><a class="home-link" :href="withBase('/demos/rich-explore')">Explore a codebase in your terminal →</a> · <a class="home-link" :href="withBase('/terminal-tools')">Use these tools with your own data →</a></p>
  <div class="learn-row">
    <a :href="withBase('/request-logs')"><small>Walkthrough</small><h3>From log file to interactive CLI →</h3><p>Build a report, reuse it in a keyboard-driven app and keep plain output for CI.</p></a>
    <a :href="withBase('/agents')"><small>For coding agents</small><h3>Give your agent working code →</h3><p>Fetch the task, imports and exact source files as text. No browser needed.</p></a>
  </div>
  <a class="story-link" :href="withBase('/status-line')"><small>Built with rich-js · cc-candybar</small><h3>It started with a status line →</h3><p>Follow one Claude Code session from terminal cells to the DOM. Switch renderers and inspect the code behind each region.</p></a>
  <p class="eyebrow">Inside the renderer</p>
  <h2>When does the terminal need a new frame?</h2>
  <a class="frame-feature" :href="withBase('/frame-scheduling')">
    <div>
      <h3>Frame scheduling lab</h3>
      <p>One signal over two seconds on a test clock. Count each draw, then change the rate or simulate a busy host.</p>
      <span class="home-link">Compare the frames →</span>
    </div>
    <div class="trace-preview" aria-label="Frame samples during the two-second held signal experiment">
      <div v-for="trace in traces" :key="trace.name" class="mini-row">
        <span>{{ trace.name }} <b>{{ trace.samples.length }}</b></span>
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
