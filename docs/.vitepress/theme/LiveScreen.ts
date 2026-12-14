/// <reference lib="dom" />
/**
 * A program running in a live terminal on a page: a live card's output
 * (theme/RichExample.ts), and the landing page's hero, one with its code
 * hidden (theme/RichShowcase.ts).
 *
 * This is where the site decides when such a program runs. It runs while its
 * card is on screen, from the start each time it scrolls into view, and
 * stops when it scrolls away. The card, not the terminal: a reader editing
 * code with a terminal scrolled out of sight still has their edit run, and
 * hears at the code how it failed. A reader who asked their system for reduced
 * motion gets one still frame instead, and a button to run it live. It wears
 * the theme of the site's color mode, as static output does.
 *
 * `program` makes the program to run, and is asked afresh for each run: the
 * terminal, and the worker it runs in, are fetched only when it first scrolls
 * into view. A new `program` is an edit: on screen it runs at once, in place
 * of the running one if that one accepts it (`LiveTerminal.edit`), and off
 * screen when it next scrolls into view.
 *
 * Its `terminal` and `contrast` are its program's (example-card.ts);
 * everything else about the terminal is `EXAMPLE_TERMINAL`'s. While it has focus every
 * key is the program's, so it says so: a ring round it, and the way out
 * (`LEAVE_HINT`) in its bar.
 *
 * What goes wrong it does not say itself: it hands each failure to `failed`,
 * and null when the newest run starts, for the card to say it where its
 * reader is looking. The card owns its one place for what went wrong.
 */
import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch, type PropType } from "vue";
import { useData } from "vitepress";
import { EXAMPLE_TERMINAL, EXAMPLE_THEMES } from "../example-terminal.js";
import type { Contrast } from "../example-card.js";
import type { TerminalSize } from "../terminal-size.js";
import { LEAVE_HINT, LiveTerminal, MINIMUM_CONTRAST, elementFont, type LiveProgram, type LiveState, type RunMode } from "./live-terminal.js";

/** What the button does, said for each state the terminal can be in. */
const BUTTON: Record<LiveState["kind"], string> = {
  idle: "Run",
  running: "Restart",
  still: "Play",
  stopped: "Run",
  exited: "Run again",
  crashed: "Run again",
};

/** What went wrong with the program on screen: it could not be started, it ended itself with a code other than 0, or it ended with an uncaught failure. */
export type LiveFailure =
  | { readonly kind: "unstarted"; readonly said: string }
  | { readonly kind: "exited"; readonly code: number }
  | { readonly kind: "crashed"; readonly report: string };

export default defineComponent({
  name: "LiveScreen",
  props: {
    program: { type: Function as PropType<() => Promise<LiveProgram>>, required: true },
    terminal: { type: Object as PropType<TerminalSize>, required: true },
    contrast: { type: String as PropType<Contrast>, required: true },
    shortcuts: Object as PropType<Record<string, string>>,
    failed: { type: Function as PropType<(failure: LiveFailure | null) => void>, required: true },
  },
  setup(props) {
    const screen = ref<HTMLElement | null>(null);
    const exported = ref("");
    const copyLabel = ref("Copy text");
    function showText(text: string) {
      exported.value = text;
      copyLabel.value = "Copy text";
    }
    async function copy() {
      const text = exported.value;
      try {
        await navigator.clipboard.writeText(text);
        if (exported.value === text) copyLabel.value = "Copied";
      } catch {
        if (exported.value === text) copyLabel.value = "Select text below to copy";
      }
    }
    // [LAW:effects-at-boundaries] The person chooses to save. No program
    // can select a filename, open a link or cause an automatic download.
    function save() {
      const url = URL.createObjectURL(new Blob([exported.value], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "report.txt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    const state = ref<LiveState>({ kind: "idle" });
    const { isDark } = useData();
    const theme = () => (isDark.value ? EXAMPLE_THEMES.dark : EXAMPLE_THEMES.light);
    const focused = ref(false);
    let ready: Promise<{ readonly live: LiveTerminal; readonly unwatch: () => void }> | undefined;
    let observer: IntersectionObserver | undefined;
    let resized: ResizeObserver | undefined;
    let onScreen = false;
    let motion: RunMode = "live";

    // The terminal, made the first time a program has loaded to run in it: one
    // made beside a failed load would stay in the card, and the next try would
    // stack another on it. One that failed to be made is forgotten, so the
    // next run tries again.
    const made = (element: HTMLElement) =>
      (ready ??= import("virtual:rich-live/runtime")
        .then((runtime) =>
          LiveTerminal.create(element, {
            runtime: runtime.default,
            terminal: { ...EXAMPLE_TERMINAL, columns: props.terminal.columns, rows: props.terminal.rows },
            theme: theme(),
            font: elementFont(element),
            minimumContrast: MINIMUM_CONTRAST[props.contrast],
            onText: showText,
          }),
        )
        .then(
        (live) => {
          live.onState((next) => {
            state.value = next;
            if (next.kind === "crashed" || (next.kind === "exited" && next.code !== 0)) props.failed(next);
          });
          return { live, unwatch: watch(isDark, () => live.setTheme(theme())) };
        },
        (error: unknown) => {
          ready = undefined;
          throw error;
        },
      ));

    // [LAW:no-ambient-temporal-coupling] Each start or stop is an ask, and
    // only the newest ask may start a program: a program that loads after the
    // terminal has scrolled away, or after a newer program, is no one's.
    let asked = 0;
    /** Run the program from the start, or as an edit of the one running. */
    const start = (mode: RunMode, how: "run" | "edit") => {
      const mine = ++asked;
      const current = () => mine === asked;
      // A terminal is made, and what went wrong cleared, only for the newest ask.
      void props
        .program()
        .then(async (program) => {
          if (!current()) return;
          const { live } = await made(screen.value!);
          if (!current()) return;
          props.failed(null);
          showText("");
          if (how === "edit") live.edit(program, mode);
          else live.run(program.script, mode);
        })
        .catch((error: unknown) => {
          if (current()) props.failed({ kind: "unstarted", said: `The live terminal could not start: ${error instanceof Error ? error.message : String(error)}` });
        });
    };
    const stop = () => {
      asked += 1;
      void ready?.then(({ live }) => live.stop(), () => {});
    };

    watch(
      () => props.program,
      () => onScreen && start(motion, "edit"),
    );

    onMounted(() => {
      const element = screen.value!;
      motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "still" : "live";
      // A fast scroll can deliver an enter and a leave in one batch; the last
      // entry is where the card is now.
      observer = new IntersectionObserver((entries) => {
        onScreen = entries.at(-1)!.isIntersecting;
        if (onScreen) start(motion, "run");
        else stop();
      });
      const card = element.closest(".rich-example-card");
      if (card === null) throw new Error("A live terminal runs only inside a card: .rich-example-card is its on-screen extent.");
      observer.observe(card);
      // The font's size follows the card's width (custom.css), so a terminal
      // made at one width is refitted when the card is resized.
      resized = new ResizeObserver(() => void ready?.then(({ live }) => live.setFont(elementFont(element)), () => {}));
      resized.observe(element);
    });

    // A terminal still being made when the page is left is disposed once made:
    // its worker must not run on behind a page nobody is reading.
    onBeforeUnmount(() => {
      asked += 1;
      observer?.disconnect();
      resized?.disconnect();
      void ready?.then(({ live, unwatch }) => {
        unwatch();
        live.dispose();
      }, () => {});
    });

    return () =>
      h("div", { class: "rich-live" }, [
        h("div", {
          class: "rich-live-screen",
          ref: screen,
          onFocusin: () => (focused.value = true),
          onFocusout: () => (focused.value = false),
        }),
        h("div", { class: "rich-live-bar" }, [
          // [LAW:single-enforcer] Touch controls type into the same terminal as a keyboard.
          ...Object.entries(props.shortcuts ?? {}).map(([label, key]) =>
            h("button", {
              type: "button", class: "rich-live-button",
              disabled: state.value.kind !== "running",
              onClick: () => void ready?.then(({ live }) => live.type(key)),
            }, label)),
          ...(focused.value ? [h("span", { class: "rich-live-hint" }, LEAVE_HINT)] : []),
          h("button", { type: "button", class: "rich-live-button", onClick: () => start("live", "run") }, BUTTON[state.value.kind]),
        ]),
        exported.value ? h("section", { class: "rich-export", "aria-label": "Last export" }, [
          h("div", { class: "rich-live-bar" }, [
            h("strong", "Last export"),
            h("button", { type: "button", class: "rich-live-button", onClick: copy, "aria-live": "polite" }, copyLabel.value),
            h("button", { type: "button", class: "rich-live-button", onClick: save }, "Save text"),
            h("button", { type: "button", class: "rich-live-button", onClick: () => showText("") }, "Close"),
          ]),
          h("textarea", { readonly: true, "aria-label": "Exported text", spellcheck: false, wrap: "off", rows: 9, value: exported.value }),
        ]) : null,
      ]);
  },
});
