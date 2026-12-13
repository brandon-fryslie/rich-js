<script setup lang="ts">
import { withBase } from 'vitepress'
import { data as demos } from '../demos.data'
import { data as incident } from '../incident.data'

const tools = demos.filter(d => d.download)
</script>

<template>
  <div class="tool-shelf">
    <article v-for="demo in tools" :key="demo.name" class="tool">
      <a :href="withBase('/demos/' + demo.name)" class="tool-link">
        <div v-if="demo.download.art === 'incident'" class="chart-art" aria-hidden="true">
          <div><b>{{ incident.route }}</b><span>p95 · {{ incident.p95 }} ms</span><span>{{ incident.errors }} × 5xx</span></div>
          <svg viewBox="0 0 576 90" preserveAspectRatio="none">
            <defs><linearGradient id="spike" x1="0" x2="0" y1="1" y2="0">
              <stop stop-color="#62edcf"/><stop offset=".36" stop-color="#739bff"/><stop offset=".68" stop-color="#ca92ff"/><stop offset="1" stop-color="#ff9276"/>
            </linearGradient></defs>
            <path :d="incident.bars" stroke="url(#spike)" stroke-width="3" stroke-dasharray="4 1" />
          </svg>
        </div>
        <div v-else class="tree-art" aria-hidden="true">
          <svg viewBox="0 0 460 132" fill="none">
            <g stroke="#65dcc2" stroke-width="1.5"><path d="M47 29v68q0 8 8 8h60M47 53q0 8 8 8h60M137 60h49q10 0 10-10v-8q0-9 10-9h64M196 46v33q0 8 10 8h64"/></g>
            <g fill="#84f5ce"><path d="M34 18h11l5 5h12v16H34z"/><path d="M108 50h11l5 5h13v16h-29z"/></g>
            <g fill="#d7f9ee" font-family="monospace" font-size="15">
              <text x="73" y="35">rich-js</text><text x="145" y="55">src</text>
              <text x="126" y="111">README.md</text><text x="286" y="38">core/noise.ts</text>
              <text x="286" y="92">host/app.ts</text>
            </g>
            <g fill="#ffe7a1"><circle cx="270" cy="33" r="5"/><circle cx="270" cy="87" r="5"/><circle cx="115" cy="105" r="5"/></g>
          </svg>
        </div>
        <div class="tool-text">
          <h3>{{ demo.title }} <span>↗</span></h3>
          <p>{{ demo.task }}</p>
        </div>
      </a>
      <div class="tool-foot">
        <a class="home-link" :href="withBase('/demos/' + demo.name)">Try it live →</a>
        <a :href="withBase('/code/' + demo.download.file)" download target="_blank" rel="noopener">↓ {{ demo.download.file }}</a>
      </div>
    </article>
  </div>
</template>
