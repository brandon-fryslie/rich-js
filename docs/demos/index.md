---
title: Live demos
layout: page
sidebar: false
---

<script setup>
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import { data as demos } from '../.vitepress/demos.data'
import ToolShelf from '../.vitepress/theme/ToolShelf.vue'
import { pageSidebarRegions } from '../.vitepress/sidebar'
const labels = new Map(pageSidebarRegions.flatMap(group => group.items.map(item => [item.link.slice(1), item.text])))
const category = ref('All')
const categories = ['All', ...new Set(demos.map(d => d.category))]
const query = ref('')
const matches = computed(() => demos.filter(d => {
  const terms = [d.name, d.title, d.task, d.adapt, d.command, ...d.guides, ...d.guides.map(g => labels.get(g))].join(' ').toLowerCase()
  return (category.value === 'All' || d.category === category.value) && query.value.toLowerCase().trim().split(/\s+/).every(word => terms.includes(word))
}))
</script>

<div class="workbench gallery">
  <p class="eyebrow">Live demos</p>
  <h1>What do you want to build?</h1>
  <p class="lede">Try a real terminal program in your browser. Change its TypeScript, then run it on your machine.</p>
  <ToolShelf />
  <div class="directory-header">
    <h2>Browse demos</h2>
    <input v-model="query" type="search" aria-label="Search demos" placeholder="Search tasks or APIs…" />
  </div>
  <div class="categories" role="group" aria-label="Demo categories">
    <button v-for="c in categories" :key="c" type="button" :aria-pressed="category === c" @click="category = c">{{ c }}</button>
    <span role="status">{{ matches.length }} of {{ demos.length }}</span>
  </div>
  <div class="directory">
    <a v-for="demo in matches" :key="demo.name" :href="withBase('/demos/' + demo.name)">
      <div><small>{{ demo.category }}</small><h3>{{ demo.title }}</h3></div>
      <p>{{ demo.task }}</p>
      <div class="topics"><span v-for="g in demo.guides.slice(0, 3)" :key="g">{{ labels.get(g) }}</span></div>
      <b aria-hidden="true">→</b>
    </a>
    <button v-if="!matches.length" @click="category = 'All'; query = ''">No matching demos. Clear filters →</button>
  </div>
  <nav class="home-reference" aria-label="More ways to explore">
    <a :href="withBase('/effects-playground')">Layer color effects →</a>
    <a :href="withBase('/frame-scheduling')">Compare frame scheduling →</a>
    <a :href="withBase('/agents')">Source for agents →</a>
  </nav>
</div>
