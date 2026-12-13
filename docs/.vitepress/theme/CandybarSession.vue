<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { withBase } from "vitepress";
import CandyTerminal from "./CandyTerminal.vue";
import { canvas, regions, type Command, type Frame, type Session } from "./candybar.js";

const frame = shallowRef<Frame>();
const problem = ref("");
const terminalError = ref("");
const surface = ref<"xterm.js" | "Direct DOM">("xterm.js");
const area = ref<HTMLElement>();
const narrow = ref(false);
const selected = ref<string>();
const hover = ref<string>();
const groups = computed(() => regions(frame.value?.rows ?? []));
const current = computed(() => groups.value.find(g => g.id === (hover.value ?? selected.value))
  ?? groups.value.find(g => g.name === "Context window") ?? groups.value[0]);
const milestones: Record<string, string> = {
  RichText: "0.4.0", ramp: "0.8.0", "Style.link": "0.11.0", Strip: "0.16.0",
};
const milestone = computed(() => current.value && milestones[current.value.api]);
const lines = computed(() => frame.value?.rows.map((_, y) => groups.value
  .filter(g => g.y === y).flatMap(g => g.parts.map(p => p.ansi)).join("")) ?? []);
const step = computed(() => frame.value?.steps[frame.value.index]);
const piece = computed(() => current.value?.parts.find(p => p.text.trim()) ?? current.value?.parts[0]);
const html = ref("");
const escape = (s: string) => s.replaceAll("\x1b", "\\x1b");
// [LAW:one-source-of-truth] Serialize the same inline style used by the direct renderer.
function remember(node: HTMLElement) {
  // Leave Vue's build-specific scope attribute out of the example.
  const span = document.createElement("span");
  span.textContent = node.textContent;
  span.style.cssText = node.style.cssText;
  html.value = span.outerHTML;
}

let worker: Worker | undefined;
let observer: ResizeObserver | undefined;
let viewport: IntersectionObserver | undefined;
let onScreen = true;
let width = 0;
function send(command: Command) { worker?.postMessage(command); }

function fit() {
  // Leave a little headroom for xterm's cell rounding at fractional zoom.
  const measure = area.value!.querySelector<HTMLElement>(".ruler")!;
  const available = Math.floor((area.value!.clientWidth - 4) / (measure.getBoundingClientRect().width / 10));
  const next = Math.max(32, narrow.value ? Math.min(44, Math.floor(available * 0.75)) : Math.min(96, available));
  if (width === next) return;
  width = next;
  send({ kind: "width", width });
}
function fail(reason: string) {
  worker?.terminate();
  worker = undefined;
  frame.value = undefined;
  problem.value = reason;
}
function connect() {
  problem.value = "";
  width = 0;
  try {
    worker = new Worker(new URL("./candybar-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Session>) => {
      if (data.kind === "error") return fail(data.reason);
      frame.value = data;
    };
    worker.onerror = event => fail(event.message || "The browser could not start the session.");
    fit();
    visibility();
  } catch (error) {
    fail(String(error));
  }
}
function inspect(id: string) {
  selected.value = id;
  hover.value = undefined;
  send({ kind: "pause" });
}
function seek(index: number) {
  send({ kind: "seek", index });
}
function visibility() {
  send({ kind: "visible", visible: onScreen && !document.hidden });
}
onMounted(() => {
  observer = new ResizeObserver(fit);
  observer.observe(area.value!);
  viewport = new IntersectionObserver(([entry]) => {
    onScreen = entry!.isIntersecting;
    visibility();
  });
  viewport.observe(area.value!);
  document.addEventListener("visibilitychange", visibility);
  connect();
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", visibility);
  observer?.disconnect();
  viewport?.disconnect();
  worker?.terminate();
});
</script>

<template>
  <section class="session" aria-label="cc-candybar session">
    <div class="top">
      <span class="identity"><i></i> cc-candybar</span>
      <div class="switch" role="group" aria-label="Renderer">
        <button v-for="mode in (['xterm.js','Direct DOM'] as const)" :key="mode"
          :aria-pressed="surface === mode" @click="surface = mode">{{ mode }}</button>
      </div>
    </div>
    <div class="stage">
      <div class="meta"><span>~/code/tidepool</span><span>{{ frame ? frame.columns + ' cols · ' + frame.rows.length + ' rows' : 'Sample session' }}</span></div>
      <div ref="area" class="area">
        <span class="ruler" aria-hidden="true">0000000000</span>
        <div v-if="problem" role="alert" class="notice">
          Couldn’t load the sample daemon. {{ problem }} <button @click="connect">Retry</button>
        </div>
        <div v-else-if="!frame" class="notice" role="status">Loading the cc-candybar browser daemon…</div>
        <div v-else-if="surface === 'xterm.js' && terminalError" role="alert" class="notice">Terminal unavailable. {{ terminalError }} Choose Direct DOM to continue.</div>
        <div v-else class="screen" @pointerleave="hover = undefined">
          <CandyTerminal v-if="surface === 'xterm.js'" :columns="frame.columns" :lines="lines" @error="terminalError = $event" />
          <div v-else class="direct" :style="{width: frame.columns + 'ch'}" aria-hidden="true">
            <div v-for="(_, y) in frame.rows" :key="y" class="dom-row"><template v-for="g in groups.filter(g => g.y === y)"><span v-for="p in g.parts" :style="p.css">{{ p.text }}</span></template></div>
          </div>
          <button v-for="g in groups" :key="g.id" class="hit" tabindex="-1"
            :aria-label="'Inspect ' + g.name + ' ' + g.text.trim()"
            :class="{ picked: g === current }"
            :style="{left: 100 * g.start / frame.columns + '%', width: 100 * g.width / frame.columns + '%',
              top: 100 * g.y / frame.rows.length + '%', height: 100 / frame.rows.length + '%'}"
            @pointermove="e => { if (e.pointerType === 'mouse') hover = g.id }" @click="inspect(g.id)" />
        </div>
      </div>
      <div class="foot">
        <span>Choose a region to inspect it</span>
        <button :aria-pressed="narrow" @click="narrow = !narrow; fit()">{{ narrow ? 'Fit width' : 'Narrow bar' }}</button>
      </div>
    </div>
    <template v-if="frame && step">
      <div class="controls">
        <button class="play" @click="send({kind: frame.playing ? 'pause' : 'play'})">{{ frame.playing ? 'Ⅱ Pause' : '▶ Play' }}</button>
        <button aria-label="Previous event" :disabled="frame.index === 0" @click="seek(frame.index - 1)">←</button>
        <input type="range" aria-label="Session event" min="0" :max="frame.steps.length-1" :value="frame.index"
          :aria-valuetext="step.caption" @input="seek(($event.target as HTMLInputElement).valueAsNumber)">
        <button aria-label="Next event" :disabled="frame.index === frame.steps.length-1" @click="seek(frame.index + 1)">→</button>
        <span>{{ frame.index + 1 }} / {{ frame.steps.length }}</span>
      </div>
      <div class="caption"><b>Turn {{ step.turn }}</b> {{ step.caption }}</div>
      <div v-if="current && piece" class="inspect">
        <div class="head">
          <select aria-label="Inspect a region" :value="current.id" @change="inspect(($event.target as HTMLSelectElement).value)">
            <option v-for="g in groups" :value="g.id" :key="g.id">{{ g.name }} · {{ g.text.trim() }}</option>
          </select>
          <a :href="withBase('/' + current.guide)">{{ current.api }} →</a>
        </div>
        <div class="reason">
          {{ current.why }}
          <a v-if="milestone" :href="'#rich-' + milestone.replaceAll('.', '-')">rich-js&nbsp;{{ milestone }}&nbsp;↓</a>
        </div>
        <details>
          <summary>Inspect the encoding <span>{{ current.width }} {{ current.width === 1 ? 'cell' : 'cells' }} · {{ current.parts.length }} {{ current.parts.length === 1 ? 'run' : 'runs' }}</span></summary>
          <div class="samples">
            <small>First visible run</small>
            <span class="piece"><span :style="piece.css" @vue:mounted="remember($event.el)" @vue:updated="remember($event.el)">{{ piece.text }}</span></span>
            <small>ANSI for xterm.js</small><samp>{{ escape(piece.ansi) }}</samp>
            <small>DOM element</small><samp>{{ html }}</samp>
          </div>
        </details>
      </div>
    </template>
  </section>
</template>

<style scoped>
.session {
  margin: 26px 0; border: 1px solid var(--work-line); border-radius: 16px; overflow: clip;
  font-size: 14px; background: var(--vp-c-bg); box-shadow: 0 12px 34px #2622580a;
}
.top,.head,.meta,.foot,.controls,.switch,.identity { display:flex; align-items:center; gap:10px }
.top,.head,.meta,.foot { justify-content:space-between }
.top,.controls,.caption,.inspect { padding:14px 20px }
.identity { font-weight:650; color:var(--work-ink) }
.identity i { width:10px; height:10px; background:#0caa88; border-radius:50%; box-shadow:0 0 0 4px #0caa881c }
.switch { padding:3px; gap:2px; background:var(--vp-c-bg-soft); border-radius:9px }
.switch button,.controls button { border-radius:7px; padding:6px 12px; font-size:13px; font-weight:600 }
.switch button[aria-pressed=true] { color:var(--work-violet); background:var(--vp-c-bg); box-shadow:0 1px 5px #16123422 }
.stage { background:v-bind("canvas.background"); color:v-bind("canvas.foreground"); padding:13px 20px; color-scheme:dark }
.meta,.foot { font-size:12px; color:#acb4d3 }
.meta,.controls span,.area,.samples samp,.piece { font-family:var(--rich-code-font-family) }
.foot button,.notice button { color:#cdbfff; text-decoration:underline; text-underline-offset:3px }
.area { position:relative; font-size:14px; line-height:1.65; padding:17px 0; min-height:118px; overflow-x:auto; display:grid; align-items:center; justify-items:start; grid-template-columns:minmax(0,1fr) }
.ruler { position:absolute; visibility:hidden }
.screen { position:relative; width:max-content; line-height:normal; white-space:pre; font-variant-ligatures:none }
.dom-row { line-height:24px; height:24px }
.dom-row span { display:inline-block; vertical-align:top; white-space:pre; text-align:center }
.hit { position:absolute; z-index:1; cursor:crosshair; border-radius:2px }
.hit.picked { box-shadow:0 0 0 2px white, 0 0 14px #ffffff4d }
.notice { font:14px/1.6 var(--vp-font-family-base); color:#dddff6 }
.controls { padding-bottom:6px }
.controls button { padding:5px 10px; border:1px solid var(--work-line); min-width:34px }
.controls .play { color:white; background:#6344ca; min-width:78px }
.controls button:disabled { opacity:.4 }
.controls input { flex:1; min-width:0; width:100%; cursor:pointer; accent-color:var(--work-violet) }
.controls span { font-size:12px; white-space:nowrap; color:var(--vp-c-text-2) }
.caption { padding-top:4px; min-height:50px; line-height:1.6 }
.caption b { color:var(--work-violet); margin-right:8px }
.inspect { border-top:1px solid var(--work-line); background:var(--work-paper) }
.head select { min-width:0; max-width:70%; color:var(--work-ink); font:600 14px var(--vp-font-family-base); background:var(--vp-c-bg); padding:6px; border-radius:6px; border:1px solid var(--work-line); appearance:auto; text-overflow:ellipsis }
.head a { white-space:nowrap; font-family:var(--rich-code-font-family); font-size:13px }
.reason { margin:10px 0; line-height:1.6 }
summary { cursor:pointer; color:var(--work-violet); font-weight:600; font-size:13px }
summary span { float:right; color:var(--vp-c-text-2); font-weight:400 }
.samples { display:grid; grid-template-columns:128px minmax(0,1fr); align-items:center; gap:8px; margin-top:12px }
.samples samp { overflow-wrap:anywhere; white-space:pre-wrap; font-size:12px; line-height:1.5 }
.piece { background:v-bind("canvas.background"); justify-self:start; color:v-bind("canvas.foreground"); padding:4px 8px; border-radius:4px; white-space:pre }
@media(max-width:640px) {
  .session { margin-inline:-12px }
  .top,.stage,.controls,.caption,.inspect { padding-inline:12px }
  .top,.controls { gap:5px }
  .switch button { font-size:12px; padding-inline:6px }
  .identity { font-size:12px; gap:6px }
  .area { font-size:12px }
  .samples { grid-template-columns:minmax(0,1fr) }
  .head select { max-width:60% }
  .controls button { min-width:29px; padding-inline:6px }
  .controls .play { min-width:62px }
  summary span { font-size:11px }
}
</style>
