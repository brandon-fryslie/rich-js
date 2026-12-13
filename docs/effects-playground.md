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

Click or drag a colored field below the preview to change its level. Hold Option (Alt) to drag at one-tenth speed or click once to nudge one step toward the pointer. Focus a field to see its value in the bar and its explanation above the controls. Use the arrow keys to adjust it. Drag `CURVE.ease` to step through the named curves. The entry exports its defaults in `CONTROLS`. Changing a field updates that object in the running preview and the literal in the editor. The optional `onControlsChanged` export rebuilds any effect state that depends on those values. Reset restores its original settings.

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
