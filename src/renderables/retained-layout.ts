import { frameTimeOf } from "../core/animation.js";
import { WeakMemo } from "../core/memo.js";
import { captureRender, render, type Renderable, type RenderOptions, type Visibility } from "../core/protocol.js";
import { Segment } from "../core/segment.js";
import { intersection, NEVER_CHANGES, type ValidityInterval } from "../core/style.js";

type Callbacks = "onVisibility" | "onValidity" | "onReads" | "onStyleError" | "declare";
const layoutOptions = {
  maxWidth: true, minWidth: true, height: true, isTerminal: true, asciiOnly: true,
  justify: true, overflow: true, noWrap: true, wordSegmenter: true, markup: true, highlight: true,
  highlighter: true, colorSystem: true, textOrder: true, terminal: true, theme: true,
  reducedMotion: true, caret: true,
} as const satisfies Record<Exclude<keyof RenderOptions, Callbacks | "frame">, true>;
const fields = Object.keys(layoutOptions) as readonly (keyof typeof layoutOptions)[];

type Report = { readonly kind: "visibility"; readonly subject: Renderable; readonly shown: Visibility }
  | { readonly kind: "validity"; readonly interval: ValidityInterval }
  | { readonly kind: "reads"; readonly at: number; readonly key: string; readonly interval: ValidityInterval };

function replay(report: Report, options: RenderOptions): void {
  switch (report.kind) {
    case "visibility": options.onVisibility?.(report.subject, report.shown); break;
    case "validity": options.onValidity?.(report.interval); break;
    case "reads": options.onReads?.(report.at, report.key, report.interval); break;
  }
}

function weakInput(value: unknown): unknown {
  return value !== null && (typeof value === "object" || typeof value === "function") ? new WeakRef(value) : value;
}

interface Drawing {
  readonly segments: readonly Segment[];
  readonly current: (() => boolean) | undefined;
  readonly inputs: readonly unknown[];
  readonly validity: ValidityInterval;
  readonly time: number;
  readonly reports: readonly Report[];
}
const layouts = new WeakMemo<Drawing, Renderable>();

/** Only one drawing per element survives a frame. A custom renderable can
 * opt in by capturing all its mutable inputs in a layoutSnapshot. */
export function retainedLayout(element: Renderable, options: RenderOptions): readonly Segment[] {
  if (!element.layoutSnapshot) return [...render(element, options)];
  const time = frameTimeOf(options);
  const inputs: unknown[] = fields.map((name) => options[name]);
  inputs.push(options.frame?.host, !!options.onVisibility, !!options.onStyleError, !!options.declare);
  let hit = true;
  const drawing = layouts.get(element, () => {
    hit = false;
    const current = element.layoutSnapshot!();
    if (!current) return { segments: [...render(element, options)], current, inputs: [], validity: NEVER_CHANGES, time, reports: [] };
    let validity = NEVER_CHANGES;
    let localReads = false;
    let live = false;
    const reports: Report[] = [];
    const { segments, committed } = captureRender(element, {
      ...options,
      onVisibility: options.onVisibility && ((subject, shown) => {
        reports.push({ kind: "visibility", subject, shown });
        options.onVisibility?.(subject, shown);
      }),
      onValidity: (interval) => {
        validity = intersection(validity, interval);
        reports.push({ kind: "validity", interval });
        options.onValidity?.(interval);
      },
      onReads: (at, key, interval) => {
        localReads = true;
        reports.push({ kind: "reads", at, key, interval });
        options.onReads?.(at, key, interval);
      },
      declare: options.declare && ((declaration) => {
        live = true;
        options.declare?.(declaration);
      }),
      onStyleError: options.onStyleError && ((error, style) => {
        live = true;
        options.onStyleError?.(error, style);
      }),
    });
    const cells = { validFrom: Segment.validFrom(segments), validUntil: Segment.validUntil(segments) };
    return {
      segments, inputs: inputs.map(weakInput), time, reports,
      current: committed || live ? undefined : current,
      validity: localReads ? { validFrom: time, validUntil: time } : intersection(validity, cells),
    };
  }, (old) => old.current !== undefined && inputs.every((value, i) => {
    const previous = old.inputs[i];
    return previous instanceof WeakRef ? value !== undefined && previous.deref() === value : previous === value;
  })
    && (time === old.time || (time >= old.validity.validFrom && time < old.validity.validUntil)) && old.current());
  if (hit) for (const report of drawing.reports) replay(report, options);
  return drawing.segments;
}
