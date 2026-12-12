---
title: Effects playground
aside: false
---

<script setup>
import { watch } from './.vitepress/effect-guide'
import { data as cards } from './effects-playground.data.ts'
</script>

# Effects playground

Each card below runs the library's [effects](/effects) on a powerline strip and a line of text. The code is the effect's own, cut from `src/renderables/effects.ts` along with everything it uses there, so the code you see is the code the library runs.

The sliders under the code are the named numbers in it: each effect's `CURVE`, the constants it is built from, and how it plays. Moving a slider edits that number in the code, and the program runs the edit in place, as it does when you type: the clock carries on from the frame it had reached, so you see the change on the effect as it plays. Reset puts both back.

A curve's `seconds` are curve time. Each frame moves curve time by `STEP`, whatever `FPS` is, so `FPS` sets only how often a frame comes. The terminal shows every color exactly as the effect draws it, so a cell fading into the background really does lose its contrast.

The graph below each strip shows its last 48 completed frames, newest at the right. Each sample measures the largest change from the original strip in any red, green, or blue channel, across its text and background colors. A dot means zero change. Taller bars mean a larger change, and the number gives the latest sample on a 0–255 scale.

<template v-for="{ effect, card } in cards" :key="effect">
  <h2 :id="effect">{{ effect }}</h2>
  <p>{{ watch[effect] }}</p>
  <RichDemo :card="card" />
</template>

<style scoped>
/* Each program is a couple of hundred lines; the sliders and the terminal stay near its top. */
:deep(.rich-example-editor .cm-editor) {
  max-height: 24rem;
}
</style>
