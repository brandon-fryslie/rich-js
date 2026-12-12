/// <reference lib="dom" />
/** Each control writes the source literal. Only the pointer gesture is local state. */
import { computed, defineComponent, h, ref, useId, type PropType } from "vue";
import { EASES } from "../../../src/core/easing.js";
import { controlHelp } from "../effect-guide.js";
import { range, spelled, tunables, type Tunable } from "../tunables.js";

const easeNames = Object.keys(EASES);
const groups = {
  Playback: ["FPS", "STEP"],
  Curve: ["CURVE"],
  Motion: ["STRIDE", "WANDER", "SETS_OFF", "LEAST", "SPREAD", "DRIEST", "DAPPLE_DRIFT", "HOP", "GLIDE", "STRAY"],
  Shape: ["SHORE_RAMP", "SHORE_SHARE", "SCALE", "PER", "ROWS", "HALO", "SHIMMER_WIDTH", "OWN", "DISSOLVE_SHAPE"],
  Rendering: ["LEGIBLE", "LEVELS", "ROUNDING", "MEASURE", "MEMO_MAX", "DRAWS"],
};

const Field = defineComponent({
  props: {
    field: { type: Object as PropType<Tunable>, required: true },
    opened: { type: [Number, String], required: true },
    helpId: { type: String, required: true },
    select: { type: Function as PropType<() => void>, required: true },
    write: { type: Function as PropType<(from: number, to: number, value: string) => void>, required: true },
  },
  setup(props) {
    const control = ref<HTMLInputElement>();
    const limits = computed(() => props.field.kind === "ease"
      ? { min: 0, max: easeNames.length - 1, step: 1 }
      : range(Number(props.opened)));
    let drag: { id: number; x: number; level: number; fineClick: boolean } | undefined;
    const set = (position: number) => {
      const value = props.field.kind === "ease" ? easeNames[position]! : spelled(position);
      const { from, to } = props.field;
      if (value !== String(props.field.value)) props.write(from, to, value);
    };
    const setLevel = (fraction: number) => {
      const { min, max, step } = limits.value;
      const level = Math.max(0, Math.min(1, fraction));
      set(Math.min(max, min + Math.round(level * (max - min) / step) * step));
      return level;
    };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      const bar = event.currentTarget as HTMLElement;
      const input = control.value!;
      const { left, width } = bar.getBoundingClientRect();
      input.focus({ preventScroll: true });
      bar.setPointerCapture(event.pointerId);
      const { min, max } = limits.value;
      const level = event.altKey ? (input.valueAsNumber - min) / (max - min) : setLevel((event.clientX - left) / width);
      drag = { id: event.pointerId, x: event.clientX, level, fineClick: event.altKey };
    };
    const move = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const width = (event.currentTarget as HTMLElement).getBoundingClientRect().width;
      const delta = (event.clientX - drag.x) / width;
      if (delta === 0) return;
      drag.fineClick = false;
      drag.level = setLevel(drag.level + delta * (event.altKey ? 0.1 : 1));
      drag.x = event.clientX;
    };
    const up = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id || !drag.fineClick || !event.altKey) return;
      const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect();
      const { min, max, step } = limits.value;
      const direction = Math.sign((event.clientX - left) / width - drag.level);
      setLevel(drag.level + direction * step / (max - min));
    };
    return () => {
      const field = props.field;
      const a11y = { "aria-label": field.name, "aria-describedby": props.helpId, onFocus: props.select };
      const { min, max, step } = limits.value;
      const position = field.kind === "ease" ? easeNames.indexOf(field.value) : field.value;
      const fraction = (position - min) / (max - min);
      const input = h("input", {
        ...a11y, ref: control, type: "range", min, max, step, value: position,
        "aria-valuetext": String(field.value),
        onInput: (event: Event) => set((event.currentTarget as HTMLInputElement).valueAsNumber),
      });
      return h("div", { class: "rich-field", style: { "--fill": Math.max(0, Math.min(100, fraction * 100)) + "%" } }, [
        h("div", {
          class: "rich-field-bar", onPointerdown: down, onPointermove: move, onPointerup: up,
          onLostpointercapture: () => { drag = undefined; },
        }, [
          input,
          h("span", { class: "rich-field-name", "aria-hidden": "true" }, field.name),
          h("span", { class: "rich-field-value", "aria-hidden": "true" }, String(field.value)),
        ]),
      ]);
    };
  },
});

/** Nested functions may declare different constants with the same name. */
function fieldsIn(source: string) {
  const seen = new Map<string, number>();
  return tunables(source).map((field) => {
    const ordinal = seen.get(field.name) ?? 0;
    seen.set(field.name, ordinal + 1);
    return { key: field.name + "/" + ordinal, field };
  });
}

export default defineComponent({
  name: "CardSliders",
  props: {
    source: { type: String, required: true },
    opened: { type: String, required: true },
    write: { type: Function as PropType<(from: number, to: number, spelling: string) => void>, required: true },
  },
  setup(props) {
    const id = useId();
    const selected = ref("");
    const original = new Map(fieldsIn(props.opened).map(({ key, field }) => [key, field.value]));
    const grouped = computed(() => {
      const fields = fieldsIn(props.source);
      const ordered = new Map<string, typeof fields>(Object.keys(groups).map((name) => [name, []]));
      ordered.set("Other", []);
      for (const entry of fields) {
        const root = entry.field.name.split(/[.#]/)[0]!;
        const group = Object.entries(groups).find(([, members]) => members.includes(root))?.[0] ?? "Other";
        ordered.get(group)!.push(entry);
      }
      return [...ordered].filter(([, members]) => members.length);
    });
    return () => {
      const fields = grouped.value.flatMap(([, entries]) => entries);
      if (!fields.length) return null;
      const active = fields.find((entry) => entry.key === selected.value) ?? fields[0]!;
      const helpId = (key: string) => id + "-" + key;
      return h("div", { class: "rich-sliders", role: "group", "aria-label": "Values in the code" }, [
        h("div", { class: "rich-controls-description" }, fields.map(({ field, key }) =>
          h("div", { key, id: helpId(key), class: { selected: key === active.key } }, [
            h("strong", field.name), "  ", controlHelp[field.name.split("#")[0]!] ?? "Adjust this value in the running program.",
          ])
        )),
        ...grouped.value.map(([name, entries]) => h("div", { class: "rich-field-group", key: name, role: "group", "aria-label": name }, [
          h("span", { class: "rich-field-group-name", "aria-hidden": "true" }, name),
          h("div", { class: "rich-field-list" }, entries.map(({ key, field }) => h(Field, {
            key, field, opened: original.get(key) ?? field.value, write: props.write,
            helpId: helpId(key), select: () => { selected.value = key; },
          }))),
        ])),
      ]);
    };
  },
});
