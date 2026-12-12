<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { END, experiments, policies, record, observeDisplay, type Experiment, type Policy, type Track, type Transport } from "../frame-experiment";

const experiment = ref<Experiment>("voyage");
const transport = ref<Transport>("deadline");
const fps = ref(30);
const cursor = ref(0);
const selected = ref<Policy>("app");
// [LAW:one-source-of-truth] A reading and its experiment travel together
// while a newly selected run is still resolving.
const recording = shallowRef<{ scene: Experiment; tracks: Track[] }>();
const tracks = computed(() => recording.value?.scene === experiment.value ? recording.value.tracks : []);
const failure = ref("");
const playing = ref(false);
let raf = 0;
const format = (time: number) => time.toFixed(3) + " s";
const visible = (track: Track) => track.frames.filter(frame => frame.time <= cursor.value + 1e-9);
const selectedTrack = computed(() => tracks.value.find(t => t.policy === selected.value));
const preview = computed(() => selectedTrack.value && visible(selectedTrack.value).at(-1));
const times = computed(() => [...new Set(tracks.value.flatMap(track => track.frames.map(frame => frame.time)))].sort((a,b) => a-b));
const comparison = computed(() => {
  const adaptive = tracks.value.find(t => t.policy === "app");
  const polling = tracks.value.find(t => t.policy === "poll");
  if (!adaptive || !polling) return "";
  const firstRevised = (track: Track) => format(track.frames.find(f => f.text === "Next stop: North Quay")!.time);
  if (experiment.value === "edit") return `Polling first saw the destination change at ${firstRevised(polling)}. Adaptive App first saw it at ${firstRevised(adaptive)}, after the notification burst.`;
  if (experiment.value === "busy") {
    const resumed = tracks.value.find(t => t.policy === "tick")!.frames.find(f => f.time >= 1.1)!;
    return `After the gap, the ferry samples elapsed time at ${format(resumed.time)}. The simulation has taken ${resumed.ticks} steps at that point. Missed ticks did not accumulate.`;
  }
  return `Across the full two seconds, adaptive App samples ${adaptive.frames.length} frames. Polling Live samples ${polling.frames.length}. Select a row to see which samples showed the same output.`;
});
function pause() {
  playing.value = false;
  cancelAnimationFrame(raf);
}
function play() {
  if (playing.value) return pause();
  if (cursor.value >= END) cursor.value = 0;
  const start = performance.now() - cursor.value * 1000;
  playing.value = true;
  const advance = (now: number) => {
    cursor.value = Math.min(END, (now - start) / 1000);
    if (cursor.value < END) raf = requestAnimationFrame(advance);
    else pause();
  };
  raf = requestAnimationFrame(advance);
}
function next() {
  pause();
  cursor.value = times.value.find(t => t > cursor.value + 1e-9) ?? 0;
}
onMounted(() => watch([experiment, transport, fps], async ([scene, clock, rate], previous, cleanup) => {
  let current = true;
  cleanup(() => { current = false; });
  pause();
  if (!previous || previous[0] !== scene) cursor.value = 0;
  failure.value = "";
  try {
    const result = await record(scene, clock, rate);
    if (current) recording.value = { scene, tracks: result };
  } catch (error) {
    if (current) { recording.value = undefined; failure.value = String(error); }
  }
}, { immediate: true }));
const measured = ref<Partial<Record<Transport, number>>>({});
const measuring = ref(false);
const measureError = ref("");
let stopObservation: (() => void) | undefined;
function measure() {
  stopObservation?.();
  measured.value = {};
  measureError.value = "";
  measuring.value = true;
  try {
    stopObservation = observeDisplay((transport, time) => {
      if (measured.value[transport] !== undefined) return;
      measured.value[transport] = time;
      if (measured.value.deadline !== undefined && measured.value.display !== undefined) {
        measuring.value = false;
        // Hand back both hosts after their active render pass has finished.
        queueMicrotask(() => stopObservation?.());
      }
    });
  } catch (error) {
    measureError.value = String(error);
    measuring.value = false;
  }
}
onUnmounted(() => { pause(); stopObservation?.(); });
</script>

<template>
<section class="lab" aria-label="Frame scheduling experiment">
  <div class="settings">
    <label>Experiment<select v-model="experiment"><option v-for="(scene, id) in experiments" :key="id" :value="id">{{ scene.title }}</option></select></label>
    <label>Clock delivery<select v-model="transport"><option value="deadline">Terminal deadline</option><option value="display">60 Hz display</option></select></label>
    <label>Host rate<select v-model.number="fps"><option :value="4">4 fps</option><option :value="8">8 fps</option><option :value="30">30 fps</option></select></label>
  </div>
  <p class="prompt">{{ experiments[experiment].prompt }}</p>
  <p v-if="failure" role="alert">{{ failure }}</p>
  <template v-else-if="tracks.length">
    <figure class="preview" aria-label="Terminal preview">
      <figcaption><strong>{{ policies[selected].name }}</strong><span>{{ preview ? "Frame drawn at " + format(preview.time) : "Awaiting first frame" }}</span></figcaption>
      <pre>{{ preview?.screen ?? "This policy has not drawn yet." }}</pre>
    </figure>
    <div class="transport">
      <button type="button" @click="play">{{ playing ? "Pause" : cursor >= END ? "Replay" : "Play" }}</button>
      <button type="button" @click="next">{{ cursor >= END ? "To start" : "Next frame" }}</button>
      <input v-model.number="cursor" aria-label="Trace time in seconds" type="range" min="0" :max="END" step="0.001" @input="pause">
      <output>{{ format(cursor) }}</output>
    </div>
    <div class="moments">
      <span>Inspect an event</span>
      <button v-for="[time, label] in experiments[experiment].moments" :key="label" @click="pause(); cursor = time">{{ label }} · {{ time.toFixed(2) }} s</button>
    </div>
    <div class="lanes">
      <div class="row axis" aria-hidden="true"><span>Rendering policy</span><span class="ruler"><span>0 s</span><span>1 s</span><span>2 s</span></span><span>Output at cursor</span></div>
      <button v-for="track in tracks" :key="track.policy" class="row lane" :aria-pressed="selected === track.policy" @click="selected = track.policy">
        <span class="name">{{ policies[track.policy].name }}</span>
        <span class="plot" aria-hidden="true">
          <i v-for="(frame, i) in track.frames" :key="i" :class="{ future: frame.time > cursor }" :style="{ left: frame.time / END * 100 + '%' }" />
          <b :style="{ left: cursor / END * 100 + '%' }" />
        </span>
        <span class="value">{{ visible(track).at(-1)?.text ?? 'Awaiting output' }}</span>
      </button>
    </div>
    <p class="legend">Each dot is one sampled frame. The vertical line marks the replay time. Select a row to inspect its samples.</p>
    <div v-if="selectedTrack" class="inspection">
      <strong>{{ policies[selected].name }}</strong>
      <p>{{ policies[selected].about }}</p>
      <div class="ledger" tabindex="0" role="region" :aria-label="policies[selected].name + ' sample log'">
        <table><thead><tr><th>Time</th><th>Delivery</th><th>Output</th><th v-if="selected === 'tick'">Model step</th><th v-if="selected === 'offscreen'">Valid until</th></tr></thead>
          <tbody><tr v-for="(frame, i) in visible(selectedTrack)" :key="i">
            <td>{{ format(frame.time) }}</td><td>{{ frame.source }}</td><td>{{ frame.text }}</td><td v-if="selected === 'tick'">{{ frame.ticks }}</td><td v-if="selected === 'offscreen'">{{ frame.validUntil === Infinity ? 'Indefinitely' : format(frame.validUntil!) }}</td>
          </tr></tbody>
        </table>
        <p v-if="!visible(selectedTrack).length">This host has produced no output yet.</p>
      </div>
    </div>
    <p class="finding">{{ comparison }}</p>
  </template>
  <p v-else>Loading the experiment…</p>
</section>
<section class="native" aria-labelledby="display-heading">
  <h2 id="display-heading">Try your own display</h2>
  <p>Give two Live hosts the same 630 ms departure deadline. One uses a platform timer, the other requests a native animation frame. Each reports the timestamp of its first sample at or beyond the boundary. Background tabs and a busy main thread can delay either sample.</p>
  <button @click="measure" :disabled="measuring">{{ measuring ? "Sampling…" : "Measure delivery" }}</button>
  <div class="readings" role="status">
    <span>Timer <strong>{{ measured.deadline === undefined ? "—" : format(measured.deadline) }}</strong></span>
    <span>Browser frame <strong>{{ measured.display === undefined ? "—" : format(measured.display) }}</strong></span>
  </div>
  <p v-if="measureError" role="alert">{{ measureError }}</p>
</section>
</template>

<style scoped>
.preview { margin:0; padding:16px 20px; color:#eaf7ff; background:#102936 }
.preview figcaption { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; font-size:13px; color:#b2d7df }
.preview pre { margin:12px 0 0; min-height:9em; overflow-x:auto; font:600 clamp(14px,2vw,20px)/1.5 var(--vp-font-family-mono); color:#aef2dc }
.native button { border-radius:6px; background:var(--vp-c-brand-3); padding:6px 14px; color:white; font-weight:600 }
.native button:disabled { opacity:.65 }
.readings { display:flex; flex-wrap:wrap; gap:12px 28px; margin:14px 0; font-family:var(--vp-font-family-mono); font-size:14px }
.lab { --accent:var(--vp-c-brand-1); margin:1.5rem 0 2rem; border:1px solid var(--vp-c-divider); border-radius:16px; background:var(--vp-c-bg); overflow:hidden }
.settings,.transport { display:flex; gap:12px; flex-wrap:wrap; align-items:center; padding:18px 20px; background:var(--vp-c-bg-soft) }
.settings label { flex:1; min-width:100px; font-size:12px; font-weight:650; color:var(--vp-c-text-2) }
.settings select { appearance:auto; display:block; margin-top:5px; width:100%; padding:7px; color:var(--vp-c-text-1); background:var(--vp-c-bg); border:1px solid var(--vp-c-divider); border-radius:6px; font:inherit }
.lab .prompt,.lab .legend,.lab .finding { margin:0; padding:14px 20px; line-height:1.5 }
.transport { padding-block:12px; border-block:1px solid var(--vp-c-divider) }
.transport button { font-weight:650; padding:4px 10px; border:1px solid var(--vp-c-divider); border-radius:6px; background:var(--vp-c-bg); font-size:13px }
.transport button:first-child { color:var(--vp-c-white); background:var(--vp-c-brand-3) }
.transport input { flex:1; min-width:72px; accent-color:var(--accent) }
.transport output,.value,.ruler,.ledger td:first-child,.ledger td:nth-child(3) { font: .8rem/1.5 var(--vp-font-family-mono); font-variant-numeric:tabular-nums }
.moments { padding:10px 20px 0; display:flex; flex-wrap:wrap; align-items:center; gap:4px 12px; font-size:12px; color:var(--vp-c-text-2) }
.moments button { padding:2px 0; color:var(--accent); font-weight:600; text-decoration:underline; text-underline-offset:3px }
.lanes { padding:12px 14px 0 }
.row { width:100%; display:grid; grid-template-columns:minmax(125px,1fr) minmax(90px,1.6fr) minmax(110px,1fr); gap:16px; padding:9px 8px; align-items:center; text-align:left }
.axis,.legend { font-size:12px; color:var(--vp-c-text-2) }
.ruler { display:flex; justify-content:space-between; font-size:11px }
.lane { border-radius:5px; min-height:42px }
.lane:hover,.lane[aria-pressed=true] { background:var(--vp-c-brand-soft) }
.name { font-size:13px; font-weight:650 }
.value { white-space:pre; font-size:12px }
.plot { position:relative; height:21px; border-block:1px solid var(--vp-c-divider); background: repeating-linear-gradient(90deg,var(--vp-c-divider) 0 1px,transparent 1px 25%) }
.plot i,.plot b { position:absolute; transform:translateX(-50%) }
.plot i { top:7px; width:6px; height:6px; background:var(--accent); border-radius:50% }
.plot .future { opacity:.27 }
.plot b { height:100%; border-left:1px solid var(--vp-c-text-2) }
.inspection { margin:0 20px 16px; padding:14px; background:var(--vp-c-bg-soft); border-radius:8px }
.inspection p { font-size:14px; margin:4px 0 12px; line-height:1.55 }
.ledger { max-height:175px; overflow:auto }
.ledger table { display:table; width:100%; margin:0; font-size:12px }
.ledger th,.ledger td { padding:4px 8px; text-align:left }
.lab .finding { border-top:1px solid var(--vp-c-divider); font-size:14px }
@media(max-width:600px) {
  .row { grid-template-columns: minmax(116px,1fr) minmax(100px,1.1fr); gap:2px 14px }
  .axis span:last-child:not(.ruler span) { display:none }
  .lane .value { grid-column:1; grid-row:auto; color:var(--vp-c-text-2) }
  .lane .plot { grid-column:2; grid-row:1 / span 2 }
  .settings,.transport { padding:12px }
  .lanes { padding-inline:8px }
}
</style>
