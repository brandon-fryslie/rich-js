---
layout: page
sidebar: false
---

<script setup>
import { useData, withBase } from 'vitepress'
import { data as demos } from '../.vitepress/demos.data'
import { pageSidebarRegions } from '../.vitepress/sidebar'
import { computed, shallowRef, watch } from 'vue'
import { decodeProgram } from '../.vitepress/playground-hash.ts'

// [LAW:dataflow-not-control-flow] The page does not branch on which demo it
// is — params is data flowing through one fixed template, the demo's card
// (docs/.vitepress/demo-card.ts).
const { params } = useData()
const demo = computed(() => demos.find(d => d.name === params.value.demo))
const labels = new Map(pageSidebarRegions.flatMap(group => group.items.map(item => [item.link.slice(1), item.text])))

// The card arrives as JSON without its program, which it carries packed in
// its playground link ([demo].paths.ts says why); the card shows once that is
// unpacked, and a page left before then never shows it.
// [LAW:no-silent-failure] A program that cannot be unpacked takes the card's
// place as the error, on the page and in the console, rather than a blank.
const state = shallowRef({ kind: 'loading' })
watch(
  () => params.value.card,
  (json, _, onCleanup) => {
    let current = true
    onCleanup(() => { current = false })
    state.value = { kind: 'loading' }
    const sent = JSON.parse(json)
    decodeProgram(sent.tryIt.program).then(
      (program) => { if (current) state.value = { kind: 'card', card: { ...sent, program } } },
      (error) => {
        console.error(`demos/${params.value.demo}: the card's program could not be unpacked`, error)
        if (current) state.value = { kind: 'failed', message: error instanceof Error ? error.message : String(error) }
      },
    )
  },
  { immediate: true },
)

const sourceHref = computed(
  () => `https://github.com/brandon-fryslie/rich-js/tree/master/examples/${params.value.demo}`,
)
</script>

<div class="workbench demo-page">
  <a class="eyebrow" :href="withBase('/demos/')">← All demos</a>
  <h1>{{ demo.title }}</h1>
  <p class="lede">{{ demo.task }}</p>
  <div class="action-row">
    <a v-if="demo.download" class="pill" download :href="withBase('/code/' + demo.download.file)" target="_blank" rel="noopener">↓ Download {{ demo.download.file }}</a>
    <a href="#use-it">Run locally</a>
    <a :href="withBase('/code/' + demo.name + '.txt')" target="_blank" rel="noopener">Agent context ↗</a>
    <a :href="sourceHref" target="_blank" rel="noopener">GitHub ↗</a>
  </div>
  <p class="try-now"><strong>Try it</strong> {{ demo.try }}</p>
  <div class="demo-workspace">
    <div class="demo-stage">
      <div class="vp-doc" :class="{ compact: state.kind === 'card' && state.card.program.terminal.columns <= 64 }">
        <RichDemo v-if="state.kind === 'card'" :key="demo.name" :card="state.card" :shortcuts="demo.keys" />
        <p v-else-if="state.kind === 'failed'" role="alert">This demo could not be opened. {{ state.message }}</p>
        <p v-else role="status">Loading the terminal…</p>
      </div>
      <p class="key-hint">Click the terminal to send keys. Press Escape then Tab to leave. Choose Try in playground to edit the running program here.</p>
    </div>
    <section id="use-it" class="use-it">
      <div>
        <h2>Use it in your project</h2>
        <p>{{ demo.adapt }}</p>
        <div class="action-row">
          <a v-for="slug in demo.guides" :key="slug" :href="withBase('/' + slug)">{{ labels.get(slug) }} →</a>
        </div>
      </div>
      <div>
        <template v-if="demo.download">
          <h3>With Node.js {{ demo.node }}</h3>
          <p>Save <a :href="withBase('/code/' + demo.download.file)" download>{{ demo.download.file }}</a> in your project, then run</p>
          <pre>npm install @promptctl/rich-js{{ '\n' }}node {{ demo.download.file }}</pre>
          <p>{{ demo.download.use }}<br><code>node {{ demo.download.file }} {{ demo.download.input }}</code>.</p>
        </template>
        <h3>From a rich-js checkout</h3>
        <p>Use Node.js <code>{{ demo.checkoutNode }}</code>.</p>
        <pre>npm ci{{ '\n' }}{{ demo.command }}</pre>
      </div>
    </section>
  </div>
</div>
