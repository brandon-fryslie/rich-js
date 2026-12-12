# Terminal Apps

`App` runs a terminal application. It takes the terminal, paints one renderable on it, repaints when you ask and when the terminal is resized, and hands the terminal back on every way the program can end — a crash included.

```ts node
import { RichText } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

const host = new NodeTerminalHost();
let presses = 0;

const app = new App({
  host,
  surface: "alternate",
  view: () => new RichText(`${presses} keys pressed — ctrl+c quits, ctrl+z suspends`),
});

app.onKey((press) => {
  if (keyName(press) === "ctrl+z") return void app.suspend();
  presses += 1;
  app.refresh();
});

await app.run();
```

`App` is on the `host` subpath, beside the `TerminalHost` it runs on. It carries no third-party dependency. An app whose view has [widgets](/widgets) in it — fields, buttons, dropdowns that take focus and clicks — is a `WidgetApp`, which is an `App` with that input added.

## Keys and the pointer

`onKey(handler)` hears every key the terminal sends, as a `KeyEvent`: the `key`, the `character` it types (`""` for a key that types none), and whether `shift`, `ctrl` and `meta` were held. `keyName(press)` is the one name a key goes by, so a keymap is a table keyed by it. A key that types a character is named by that character — `q`, `G`, `>` — and any other key by its name — `up`, `enter`, `space`, `f5` — with the modifiers held in front, always in the order `ctrl+`, `meta+`, `shift+`: `ctrl+z`, `shift+tab`, `meta+left`. Shift is never named on a character, which already carries it, with Alt held or not: Shift+G is `G`, Alt+Shift+G is `meta+G`.

With `keyboard: "kitty"` the app asks the terminal for the kitty keyboard protocol each time it takes it, and where it answers, Escape, Alt chords and every Ctrl chord arrive unambiguously. A key with no Ctrl keeps its legacy name. A Ctrl chord is named by the key pressed, with its `shift+`: Ctrl+I is `ctrl+i` beside `tab`, Ctrl+M is `ctrl+m` beside `enter`, Ctrl+\[ is `ctrl+[` beside `escape`, Ctrl+Space is `ctrl+space`, and Ctrl+Shift+C is `ctrl+shift+c`. A Ctrl or Alt chord is named by the key's place on a US layout, so Ctrl+C is `ctrl+c` on a Cyrillic layout too. `quitKeys` takes those names, and one only the protocol reports fires only where the terminal answered. It pops the protocol when it hands the terminal back. The ask is a round trip a program's own asks wait behind, so the default is `"legacy"`.

`onPaste(handler)` hears a paste as the text pasted, each line break `\n`. The app turns on the terminal's bracketed paste while it holds it and off when it hands it back, so a paste arrives as one event and never as the keys it holds: a pasted line break submits nothing, and a pasted Ctrl+C quits nothing. A paste whose end never arrives ends after two seconds without a byte, still one paste. A terminal without bracketed paste sends a paste as keys, as before.

`onMouse(handler)` hears every pointer event but the vertical wheel — presses, releases, motion and sideways scrolling — at the terminal cell under the pointer, counted from 0. Only the alternate surface reports the pointer. Each returns a function that stops the handler hearing.

`app.pointerShape` sets the pointer's shape over the terminal by its CSS `cursor` name — `"pointer"`, `"text"`, `"default"` and the rest of `PointerShape` — on a terminal that reads OSC 22, while the app runs; the shape it already has writes nothing, and the app gives the terminal its default back when it hands it back. A name outside `PointerShape` throws a `TypeError`, whether or not the app has started, since OSC 22 carries the name as it is. A [`WidgetApp`](/widgets) sets it from the widget under the pointer.

`onWheel(handler)` is offered each notch of the wheel as a `WheelEvent` — the cell under the pointer and `lines`, `1` towards the end of the content and `-1` back — and returns whether it moved anything with it. A notch nothing moved with is passed outward, to the host's `passWheel`: on a page the page scrolls, and in a terminal, which is the outermost thing, nothing happens. An app that reads no wheel passes every notch, so a still app on a page never traps the page's scrolling. A `WidgetApp` offers the wheel to the viewport under the pointer first, then to its own `onWheel` handlers.

Ctrl+C stops the app. No other key means anything to the app: every other key does what your handlers make it do, so `q` quits only an app that binds it. `quitKeys` lists the keys that stop the app, by `keyName`, and they are heard before any handler, so no handler can swallow one. `["ctrl+c"]` is the default; `[]` leaves every key to you. A name no key goes by — `esc`, `Ctrl+C`, `shift+g` — throws when the app is made, rather than binding a key that never fires:

```ts silent
import { RichText } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

let last = "nothing yet";
const app = new App({
  host: new NodeTerminalHost(),
  surface: "inline",
  quitKeys: ["q", "escape"],
  view: () => new RichText(`last key: ${last} — q or escape quits`),
});
app.onKey((press) => {
  last = keyName(press);
  app.refresh();
});
```

A handler that throws ends the app with its error, as a frame that throws does.

## The view is asked for every frame

`view` returns the app's root renderable, and `App` calls it once per frame. Keep your state in variables or a store, and build the view from it: the frame always shows the state as it was when the frame was painted. The function is called while the frame is drawn, so it builds and changes nothing; change state in a handler, then ask for a frame. `view` can also be the renderable itself, such as a `Layout` whose cells you update.

`refresh()` asks for a frame. It paints once, after the current task, so several changes made together land in one frame. A resize repaints on its own, so a view that reads the terminal's size shows the new one with no handler of yours:

```ts silent
import { RichText } from "@promptctl/rich-js";
import { App } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

const host = new NodeTerminalHost();
const app = new App({
  host,
  surface: "alternate",
  view: () => new RichText(`${host.size().cols} × ${host.size().rows}`),
});
```

The root renders at the terminal's width, with the terminal's rows as its [height](/protocol). On the alternate screen those rows are a region, so a [`Layout`](/layout) fills the whole screen. No row is drawn wider than the terminal or below its last row.

## Animating at a frame rate

Compare adaptive, polling, tick-driven and manual rendering in the [frame scheduling lab](/frame-scheduling).

Place an [animation](/animation#placing-one) anywhere in the view. The app draws the first frame on startup, then uses the visible cells and layout to determine when another frame is needed. A spinner in a panel advances on its own. A focused software caret wakes at its next blink. An element scheduled to enter later can request that wake even while it occupies no cells. Once everything holds still, the app leaves no animation request pending.

`rate` caps automatic animation samples and defaults to 30 fps. If several changes fall inside one interval, the next frame shows the current animation time. To drive the presentation yourself, set `autoRefresh: false` and call `app.refresh()` when a sample is wanted. Refresh requests coalesce. Resize, resume and timeline changes still request a frame in manual mode.

For a simulation or a dashboard that samples external state, pass `onTick(time)` to `App`. The host runs it before drawing a due frame at `rate`, with time in seconds on the host clock. Input can redraw the current state between ticks. A late presentation advances one step, and suspending the app pauses the ticks until it resumes. An explicit tick handler continues to receive ticks when automatic sampling of the view is disabled.

Every animation is drawn at the frame's time: the app's `clock` read through its [timeline](/animation#playing-in-a-live-or-an-app), which plays from when the app was made at the clock's pace unless the `timeline` option gives another. Setting `app.timeline` paints one frame for the new time, and a paused timeline leaves nothing ticking until it plays again. To show the time itself, map `Animation.time()` to what shows it:

```ts silent
import { Animation, RichText, frameRate } from "@promptctl/rich-js";
import { App } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

const app = new App({
  host: new NodeTerminalHost(),
  surface: "inline",
  rate: frameRate(0.5),
  view: Animation.map(Animation.time(), (t) => new RichText(`${Math.floor(t)} s since start`)),
});
```

`frameRate` takes a positive, finite number of frames a second whose interval fits a platform timer (at most 2,147,483,647 ms), so `frameRate(0.5)` paints once every two seconds; anything else throws. The rate is 30 frames a second unless you give one, and `app.rate` reads it and sets it: an animation under way goes on at the new rate from its next frame. Nothing the view draws reads a clock: an [effect](/effects) is drawn at the frame's time, so the same view runs at 30 frames a second and at one every two seconds.

All queued frames use the app’s `Clock`. In a terminal, the system clock wakes once at the deadline. In a browser it presents on `requestAnimationFrame` and converts the callback timestamp to seconds. During a long hold it sleeps until shortly before the deadline, then presents once the browser timestamp reaches it. A custom clock may provide `requestFrame(paint)`, returning its cancellation function. Clocks implementing only `now`, `at` and `every` use deadline callbacks directly.

Custom hosts can import `drawView(view, { now, timeline }, host, options)`. It returns the shaped `lines`, sample time `t`, and `validUntil` in host seconds. Supply the optional shaping callback to crop or pad the output before visible cell validity is collected. The offscreen example in `examples/animation-playground/sample.ts` records a panel at each step of its sequence without starting a timer.

## Two surfaces

`surface: "alternate"` paints on the alternate screen buffer, the whole terminal, and the terminal reports the pointer — presses, motion and the wheel — as input. When the app stops, the terminal shows what it showed before the app started.

`surface: "inline"` paints downward from the start of the cursor's line, as tall as the frame and no taller than the terminal. That line is the frame's first row, so end anything you print before starting the app with a newline. Each frame overwrites the last one in place. When the app stops, the last frame stays on the terminal and the cursor moves below it. The terminal does not report the pointer: it reports a pointer by its row on the screen, and an inline app does not know which row its frame starts on.

## ASCII-only terminals

`asciiOnly: true` paints every frame for a terminal that draws only ASCII: every glyph the library chooses, from borders to widget marks, is drawn in ASCII. It is the same switch as on a [`Console`](/console#ascii-only-terminals).

## Reduced motion

`reducedMotion: true` paints every animation placed in the view as its `reduced()` form, with its motion taken out, and wakes only when content changes. The time itself is not motion: a clock mapped from `Animation.time()` keeps the time, and the app paints it at its rate. It is the same switch as on a [`Console`](/console#reduced-motion); [Animation](/animation#reduced-motion) says what each kind is reduced to.

## Style names and drawing options

`terminal`, `theme`, `onStyleError`, `markup`, `highlight` and `highlighter` are the [`Console`](/console) options of the same names, and every frame is drawn with them, as `asciiOnly` is above. `theme` is the [`Theme`](/protocol#drawing-with-theme-names) a frame resolves style names against. Without one, a frame knows only the built-in names: a `RichText` styled with a name your theme adds draws plain, and `getStyle` throws for it. `onStyleError` [hears each style a frame drops](/style#reporting-dropped-styles), a name your theme lacks included:

```ts silent
import { RichText, Theme } from "@promptctl/rich-js";
import { App } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

const app = new App({
  host: new NodeTerminalHost(),
  surface: "inline",
  theme: new Theme({ "health.up": "bold green" }),
  onStyleError: (error) => {
    throw error;
  },
  view: () => new RichText("● up", { style: "health.up" }),
});
```

A `WidgetApp` takes the same options. Its `theme` names styles; it does not color the widgets, each of which takes its own [`theme`](/widgets#the-widgets) palette.

## Asking the terminal

A terminal reports what it is when asked, and a running app is what asks: it holds raw mode and reads the terminal's input, so the reply comes back to the ask and never reaches a key handler. `app.ask(queries)` writes the queries, then Primary Device Attributes (DA1, `ESC [ c`), and resolves with the replies heard before DA1's. Every terminal descended from the VT100 answers DA1, and a terminal answers in the order it was asked, so a query with no reply by then is one the terminal does not support, known without waiting. The `timeout`, half a second unless given, is only for a terminal that answers nothing, DA1 included.

The result says how the ask ended: `answered`, `timeout`, `left` (the app handed the terminal back first), or `unasked` (the host writes to no terminal). It rejects only when writing to the terminal throws. Asks run one at a time, and only while the app runs: an ask from an app that has stopped or suspended ends `left`, and one from an app that has not started, or with a timeout that is not a positive, finite number of seconds, throws. A reply that arrives after its ask has ended is dropped rather than typed when it arrives in one read; one split across reads by then cannot be told from Alt+], Alt+P or Alt+_ typed fast, and is read as those keys.

`terminalColors(app)` asks OSC 10 and OSC 11 for the terminal's own foreground and background, and returns the terminal the app draws on with them in place, or `undefined` when the terminal did not report both. Set it as `app.terminal`, and every frame from the next on measures its contrast against the colors actually on screen rather than the ones the color depth assumes:

```ts node
import { RichText } from "@promptctl/rich-js";
import { App, terminalColors } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";

const app = new App({
  host: new NodeTerminalHost(),
  surface: "inline",
  view: (): RichText => new RichText(`drawn on ${app.terminal.backgroundColor.hex}`),
});
const running = app.run();
const learned = await terminalColors(app);
if (learned !== undefined) app.terminal = learned;
await running;
```

Inside tmux, tmux answers OSC 10 and OSC 11 itself, with its client terminal's colors, and only DA1 when no client is attached. `npm run terminal-colors` shows what your terminal says.

## Every exit hands the terminal back

While it runs, the app hides the cursor — but on the cell a frame asks for it, a focused [text field](/widgets#textinput)'s editing point, where it shows it in the shape asked for — switches the terminal to raw mode and, on the alternate surface, enters the alternate screen and turns on pointer reporting. All of it is undone when:

- you call `stop()` — `run()` resolves. Called before `run()`, it keeps the app from ever taking the terminal, and `run()` rejects;
- the view throws while a frame is painted — `run()` rejects with that error;
- a key or pointer handler throws — `run()` rejects with that error;
- you call `fail(error)` — `run()` rejects with `error`. Code of yours that the app does not call — a timer, a promise's callback — ends the app this way when it throws, so the error reaches `run()`'s caller with the terminal already handed back;
- the program ends under the app: `process.exit`, `SIGINT`, `SIGTERM`, `SIGHUP`, an uncaught exception or an unhandled rejection — `run()` does not settle, so no code after it runs while the program ends.

In that last case the program still ends the way it would have without the app. A signal still terminates the process, `process.exit` keeps its exit code, and a crash is still reported — after the terminal is handed back, so the report lands on the normal screen instead of vanishing with the alternate one. That holds for [`installTraceback`](/traceback) whichever you set up first.

A handler registered with the host's `onExit` runs once, synchronously, as the program ends. If it throws, the ending is still the one above: the node host writes the error to stderr as a [traceback](/traceback), under a line saying an exit handler threw, and the process ends only once stderr has taken it. A promise the handler returns is not awaited.

Every step of the hand-back is tried, even when one before it throws — a write to a stdout whose reader has gone, say — so raw mode is turned off and the host is stopped whatever happened first. What was thrown is raised once all of it has run: `run()` rejects with it, or, when more than one step threw, with an `AggregateError` holding each, the view's or `fail`'s error first. When the program is ending under the app, the app's own exit handler throws it, and the node host reports it as above. Taking the terminal is held to the same rule: a take, a first frame or a resume that throws ends the app with that error, and `run()` rejects with it rather than throwing.

Call `stop()` or `suspend()` from input handlers, between frames, or after presentation in `onPaint`. Calling either during render or measure throws `RenderWriteError` synchronously. An uncaught render error rejects `run()` after the terminal is handed back. A view can also fail the app explicitly with `fail(error)`. An `onPaint` handler that stops the app is the last one called.

## Lasting changes

Some changes outlast the bytes that make them: the terminal keeps a pushed kitty keyboard mode, a title saved on its title stack, or a notification whose clicks it reports, until something undoes them. The app records each one with its undo, decided together under the same features, and every way it hands the terminal back undoes each once, the last made first. A change whose undo would not be sent is not made, since nothing could take it back. If a write fails part-way, a pop that would take someone else's entry off a stack is not sent, while a close by id still is. The send log records each of these decisions.

A subclass keeps a change of its own through the protected `change`, which names the request that makes it and the one that undoes it, each a feature of the terminal and the value asked of it. The app decides both together on every take it holds, under that take's features, and only where someone is at a terminal. It makes the change now if it runs, otherwise when `run()` starts, and again on each resume after `suspend()`. Every hand-back undoes it with the app's own changes. The function `change` returns undoes it at once and stops it being made again. A feature that pushes onto a stack the terminal keeps names it (`pushes`), and a second kept change pushing onto the same stack is refused until the first is let go, since letting the first go would pop the second. `restores` names the parts of what frames declare that the undo puts back to what they were when the change was made; the app takes them as shown again and sends what its frames declare only where it differs. `change` throws once the app has stopped, and, like the setters above, `change` and the function it returns throw while a frame is drawn.

```ts silent
import { App, type TerminalFeature } from "@promptctl/rich-js/host";

// xterm's alternate scroll mode: the wheel arrives as arrow keys on the alternate screen.
const ALTERNATE_SCROLL: TerminalFeature<boolean> = {
  name: "alternate scroll",
  encodings: [
    {
      name: "DECSET 1007",
      terminals: "any",
      failure: "ignored",
      routes: { tmux: "native", screen: "native", zellij: "native", editor: "native" },
      encode: (on) => `\x1b[?1007${on ? "h" : "l"}`,
    },
  ],
};

class ScrollingApp extends App {
  // Calling this undoes the mode and stops it being made again. Resetting a
  // mode twice does no more than once, so the reset is idempotent.
  readonly stopScrollingWithTheWheel = this.change({
    made: { feature: ALTERNATE_SCROLL, value: true },
    undo: { feature: ALTERNATE_SCROLL, value: false },
    idempotent: true,
    restores: [],
  });
}
```

## Suspending

In raw mode Ctrl+Z reaches the program as a key (`ctrl+z`), not as the signal that suspends it, so the app decides what it means: bind it to `suspend()`, as the first example does. `suspend()` hands the terminal back and stops the process the way the shell's job control does — the whole job, so a launcher such as `npm run` stops with it and the shell gets its prompt back. When the user runs `fg`, the app takes the terminal again and repaints; the promise `suspend()` returned resolves then.

## The same app in a browser

Build the app over a `BrowserTerminalHost` instead — it wraps an [xterm.js](https://xtermjs.org) terminal and takes `passWheel`, what scrolls the page by a notch the app passed outward — and nothing else changes. The page owns the terminal, so in a browser nothing ends the program under the app, and `suspend()` hands the terminal back and takes it again at once.

The `rich-explore`, `rich-dash` and `claude-sessions` demos are each an `App`; each runs in node from its own npm script and on this site's [demos page](/demos/) from the same source.
