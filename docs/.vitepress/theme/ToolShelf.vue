<script setup lang="ts">
import { withBase } from 'vitepress'
import { data as demos } from '../demos.data'
import { data as incident } from '../incident.data'

const order = ['incident', 'agent', 'palette', 'wire']
const tools = order.map(art => demos.find(d => d.download?.art === art)!)
const swatches = ['#75ddf1','#bd93f9','#ff79c6','#50fa7b','#f1fa8c','#ff5555','#f8f8f2','#282a36']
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
        <div v-else class="tool-art" :class="demo.download.art" aria-hidden="true">
          <svg v-if="demo.download.art === 'agent'" viewBox="0 0 460 132">
            <g font-family="monospace" font-size="15" fill="#ccf9ee">
              <text x="24" y="30">REPLAY   2×</text><text x="305" y="30" fill="#ffad95">× Bash failed</text>
              <text x="24" y="112">Read</text><text x="137" y="112">Edit</text><text x="266" y="112" fill="#ffad95">Bash</text><text x="394" y="112">Read</text>
            </g>
            <rect v-for="n in 46" :key="n" :x="16 + n * 9" y="54" width="6" :height="n === 30 ? 34 : 24"
              :fill="n === 30 ? '#ff886b' : n > 30 ? '#47717a' : n % 4 ? '#72ebce' : '#c6b5ff'"/>
            <path d="M281 37h16l-8 10z" fill="#ff886b"/>
          </svg>
          <svg v-else-if="demo.download.art === 'palette'" viewBox="0 0 460 132">
            <g font-family="monospace" font-size="15" fill="#efe6fa">
              <text x="24" y="28">dracula</text><text x="284" y="28">24-bit → 256 → 16</text>
              <g v-for="(swatch,i) in swatches" :key="swatch">
                <rect :x="24 + i*52" y="45" width="47" height="74" rx="5" :fill="swatch"/>
                <text :x="36+i*52" y="101" font-size="19" :fill="i===7 ? '#fff' : '#292634'">Aa</text>
              </g>
            </g>
          </svg>
          <svg v-else viewBox="0 0 460 132" font-family="monospace" font-size="15" fill="#d7ecff">
            <text x="24" y="30">OSC 52 · clipboard</text><text x="306" y="30" fill="#81efd4">passthrough ✓</text>
            <g stroke="#5cd8cf" fill="none" stroke-width="2">
              <path d="M64 79H390" stroke-dasharray="5 4"/>
              <rect x="24" y="58" width="80" height="42" rx="7" fill="#173850"/>
              <rect x="178" y="58" width="104" height="42" rx="7" fill="#173850"/>
              <rect x="352" y="58" width="84" height="42" rx="7" fill="#173850"/>
              <path d="M163 72l8 7-8 7M338 72l8 7-8 7"/>
            </g>
            <text x="50" y="84">App</text><text x="211" y="84">tmux</text><text x="367" y="84">iTerm2</text>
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
