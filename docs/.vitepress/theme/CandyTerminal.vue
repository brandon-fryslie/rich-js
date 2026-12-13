<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { canvas } from "./candybar.js";
import type { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

const props = defineProps<{ lines: string[]; columns: number }>();
const emit = defineEmits<{ error: [reason: string] }>();
const host = ref<HTMLElement>();
let terminal: Terminal | undefined;

function paint() {
  if (!terminal) return;
  terminal.resize(props.columns, props.lines.length);
  terminal.write("\x1b[?25l\x1b[H\x1b[2J" + props.lines.join("\r\n"));
}
watch(() => props.lines, paint, { flush: "post" });
onMounted(async () => {
  try {
    const [{ Terminal }, { Unicode11Addon }] = await Promise.all([
      import("@xterm/xterm"), import("@xterm/addon-unicode11"), document.fonts.load("14px 'Rich Powerline'", ""),
    ]);
    // [LAW:no-ambient-temporal-coupling] Changing surfaces unmounts the
    // terminal even while its font and JS are still loading.
    if (!host.value) return;
    const font = getComputedStyle(host.value);
    terminal = new Terminal({
      cols: props.columns, rows: props.lines.length,
      fontSize: parseFloat(font.fontSize), fontFamily: font.fontFamily,
      allowProposedApi: true, disableStdin: true, scrollback: 0, lineHeight: 1.45,
      theme: canvas,
    });
    // The bar counts 🍫 as two cells. xterm's default Unicode 6 table
    // counts one, shifting every clickable separator to its right.
    terminal.loadAddon(new Unicode11Addon());
    terminal.unicode.activeVersion = "11";
    terminal.open(host.value);
    terminal.attachCustomWheelEventHandler(() => false);
    paint();
  } catch (error) {
    emit("error", String(error));
  }
});
onBeforeUnmount(() => terminal?.dispose());
</script>

<template>
  <div ref="host" aria-hidden="true" inert></div>
</template>
