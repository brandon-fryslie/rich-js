---
title: Playgrounds
layout: page
sidebar: false
---

<script setup>
import { withBase } from 'vitepress'
import { data as demos } from './.vitepress/demos.data'
import { data } from './playground.data'
</script>

<RichPlayground>
  <div class="play-index">
    <p class="eyebrow">Interactive examples</p>
    <h1>Playgrounds</h1>
    <p>Pick a program, then choose <strong>Try in playground</strong> to edit it right on the page. Use <strong>Share program</strong> to open a link with your changes.</p>
    <h2>Complete programs</h2>
    <div class="play-links">
      <a v-for="demo in demos" :key="demo.name" :href="withBase('/demos/' + demo.name)">{{ demo.title }} <span>→</span></a>
    </div>
    <h2>Color effects</h2>
    <div class="play-effects">
      <a v-for="effect in data.effects" :key="effect" :href="withBase('/effects-playground#' + effect)">{{ effect }}</a>
    </div>
    <h2>Examples by guide</h2>
    <div class="play-links">
      <a v-for="guide in data.guides" :key="guide.link" :href="withBase(guide.link)">{{ guide.title }} <span>{{ guide.count }} {{ guide.count === 1 ? 'example' : 'examples' }}</span></a>
    </div>
  </div>
</RichPlayground>
