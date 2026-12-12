---
exampleContext: |
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const jobs = ["lint", "test", "build", "package", "deploy"].map((name) => ({ name }));
  const runJob = (_job: { name: string }) => sleep(700);
  const services = ["api", "web", "worker", "cron"];
  const fetchData = async () => services.map((name) => ({ name, load: Math.round(Math.random() * 100) }));
  const buildTable = (rows: Array<{ name: string; load: number }>) => {
    const table = new Table({ box: ROUNDED, borderStyle: "blue" });
    table.addColumn("Service");
    table.addColumn("Load", { justify: "right" });
    for (const { name, load } of rows) {
      const color = load > 80 ? "red" : load > 50 ? "yellow" : "green";
      table.addRow(`[bold]${name}[/]`, `[${color}]${load}%[/]`);
    }
    return table;
  };
  const doWork = async (progress: Progress) => {
    const task = progress.addTask("Migrating...", { total: 40 });
    for (let i = 0; i < 40; i++) {
      await sleep(60);
      progress.updateTask(task, { advance: 1 });
    }
  };
  const renderable = new Panel("[bold]status[/]");
---

# Live Display

A live display keeps a renderable fixed at the bottom of the terminal, refreshing it as data changes. Progress bars and status spinners are built on top of this primitive. Use it directly for custom animated output.

The examples on this page run live. In them, `sleep(ms)` waits, and `jobs`, `runJob()`, `fetchData()`, `buildTable()` and `doWork()` stand for your own work and the data it produces.

## Basic usage

Pass a renderable to the `Live` constructor and mutate it inside the block. The display updates automatically:

```typescript live
import { Console, Live, Table } from "@promptctl/rich-js";

const console = new Console();

const table = new Table();
table.addColumn("Job");
table.addColumn("Status");

const live = new Live(table, { console });
live.start();
try {
  for (const job of jobs) {
    await runJob(job);
    table.addRow(job.name, "[green]done[/green]");
    // The next poll includes this row.
  }
} finally {
  live.stop();
}
```

The first frame appears at startup. The default auto-refresh picks up in-place mutations at its next poll.

## Replacing the renderable

When content is too dynamic to express as mutations to a single object, swap in a completely new renderable with `update()`:

```typescript live
const live = new Live(buildTable(await fetchData()), { console });
live.start();
try {
  for (let i = 0; i < 20; i++) {
    const freshData = await fetchData();
    live.update(buildTable(freshData));
    await sleep(500);
  }
} finally {
  live.stop();
}
```

`update()` can also force an immediate refresh: `live.update(newRenderable, { refresh: true })`.

## Alternate screen (fullscreen)

Enter fullscreen mode with `altScreen: true`. `start()` switches to the alternate screen buffer and `stop()` restores the original. Each frame is the whole screen: the renderable is handed the terminal's rows as a region, so a `Layout` divides all of them, and a shorter frame is padded to the bottom row:

```typescript live
const layout = new Layout(undefined, { name: "root" });
layout.splitColumn(
  new Layout(new Panel("[bold magenta]deploy[/] [dim]·[/] production", { expand: true, borderStyle: "magenta" }), { size: 3 }),
  new Layout(undefined, { name: "body" }),
);

const live = new Live(layout, { altScreen: true, console });
live.start();
try {
  // the terminal is in fullscreen
  for (let left = 5; left > 0; left--) {
    layout.getByName("body")!.update(
      new Panel(`[bold]Fullscreen[/] — back to the page in [yellow]${left}[/]`, { expand: true, borderStyle: "cyan" }),
    );
    live.refresh();
    await sleep(1000);
  }
} finally {
  live.stop(); // terminal restored
}
console.print("[green]:check_mark:[/] back on the main screen, where the page's output was");
```

See [Layout](./layout) for structuring complex fullscreen content.

## Transient display

Clear the live display when done instead of leaving the final frame. Here the table vanishes and only the line printed after it stays:

```typescript live
const table = new Table({ box: ROUNDED, borderStyle: "cyan" });
table.addColumn("Job");
table.addColumn("Status");

const live = new Live(table, { transient: true, console });
live.start();
try {
  for (const job of jobs) {
    await runJob(job);
    table.addRow(job.name, "[green]done[/]");
  }
} finally {
  live.stop();
}
console.print(`[bold green]:check_mark: ${jobs.length} jobs done[/]`);
```

## Auto-refresh

Interactive `Live` draws its initial content immediately. By default it polls for in-place changes four times per second. Set `refreshPerSecond` to change that cadence. Between polls, discrete changes such as spinner steps also request a frame at their own boundary, limited to 60 animation samples per second. Continuously changing content is sampled at the polling rate.

Use `autoRefresh: "animation"` for content that describes when it changes. In this mode `refreshPerSecond` caps animation samples (60 fps by default). Its animations play while they move, and settled or paused content sleeps. Replacing its view with `update(view)` requests a frame. Use `autoRefresh: false` to present subsequent changes with `refresh()` or `update(view, { refresh: true })`. Files and pipes receive the final frame at stop and arm no presentation timers. All modes use the supplied [clock](/app#animating-at-a-frame-rate).

```typescript live
const counter = new Panel("", { expand: false, borderStyle: "magenta" });
const live = new Live(counter, { autoRefresh: false, console });
live.start();
try {
  for (let n = 1; n <= 50; n++) {
    live.update(new Panel(`frame [bold magenta]${n}[/] of 50`, { expand: false, borderStyle: "magenta" }), { refresh: true });
    await sleep(100);
  }
} finally {
  live.stop();
}
```

## A view drawn for a time

Nothing a `Live` draws reads a clock. Each frame is drawn for one time, in seconds on the `Live`'s clock, and every [animation](/animation) placed in the view, such as a [`Spinner`](/frames#spinners), a [`FrameSequence`](/frames) or an [effect](/effects), draws at that time, its cells saying when it next changes. To show the time itself, such as an elapsed time, map `Animation.time()` to what shows it. The same time draws the same bytes at four frames a second or sixty, and a `Live` on a hand-moved `Clock` draws the frames for that clock's time. A view can also be a function, asked for the renderable once per frame and handed nothing, which builds it from the program's state as it is then:

```typescript live
import { Animation, Group, Live, RichText, Spinner } from "@promptctl/rich-js";

const spinner = new Spinner("dots", "working");
const elapsed = Animation.map(Animation.time(), (t) => new RichText(`${t.toFixed(1)}s elapsed`));
const live = new Live(new Group(spinner, elapsed), { refreshPerSecond: 12.5, console });
live.start();
try {
  await sleep(3000);
} finally {
  live.stop();
}
```

A renderable passed instead is drawn as it is at each frame, and is never handed a `t`. An [`Animation`](/animation) of a renderable is the third kind of view: it says itself when what it draws changes, so a frame held until a switch is drawn at the switch, between two of the rate's frames. A renderable or a function may also change with state the `Live` cannot see, so the auto-refresh polls them at its rate, as Rich's does. In animation-only mode a tween stops requesting frames when it arrives. `update()` takes any of the three.

`t` is the time since the `Live` was made, read off its clock through its [timeline](/animation#playing-in-a-live-or-an-app), which plays from then at the clock's pace unless the `timeline` option gives another. Setting `live.timeline` to a paused, sought, reversed or faster one draws one frame for its new time. Paused, every view is drawn at the held time. The auto-refresh still polls it at the rate, since a view may read state the `Live` cannot see, and the state it reads stays current; a placed animation draws its held frame each time.

## When a frame fails to render

`Live` renders each frame in full before it writes anything, so a renderable whose `render` throws leaves the last good frame on the terminal, and the error goes to whoever called `refresh()`. A failed manual refresh cancels its pending wake. Repair or replace the view and call `refresh()` to resume. If the auto-refresh timer is what called it, there is no caller: `Live` stops, shows the cursor and leaves the alternate screen, then lets the error go on uncaught; after that `refresh()` draws nothing and `stop()` has nothing left to do. If the final frame `stop()` draws throws, `stop()` hands the terminal back the same way and then rethrows.

## Vertical overflow

When the renderable is taller than the terminal:

| Mode | Behavior |
|---|---|
| `"crop"` | Show up to terminal height; hide the rest |
| `"ellipsis"` | Same as crop, but replace the last visible line with `...` (default) |
| `"visible"` | Show the full renderable (cannot be properly cleared in this mode). On the alternate screen a frame never grows past the screen, so this crops too |

This terminal is 24 rows tall, and the table grows to 40:

```typescript live
const tall = new Table({ box: ROUNDED });
tall.addColumn("Line");
const live = new Live(tall, { verticalOverflow: "ellipsis", console });
live.start();
try {
  for (let i = 1; i <= 40; i++) {
    tall.addRow(`[cyan]row ${i}[/]`);
    await sleep(80);
  }
} finally {
  live.stop();
}
```

## Print and log during live display

Output printed through `live.console` — the console the live display draws on — appears above the live area without disrupting it:

```typescript live
const progress = new Panel("[yellow]working…[/]", { expand: false });
const live = new Live(progress, { console });
live.start();
try {
  for (const job of jobs) {
    await runJob(job);
    live.console.print(`[green]:check_mark:[/] ${job.name} complete`);
    // output appears above the live region, scrolling normally
  }
} finally {
  live.stop();
}
```

::: warning Print through the console the Live draws on
Only `live.console` steps around the frame. Anything else that writes to the same terminal while the display runs — another `Console`, or `process.stdout.write` — lands on the frame, and the next refresh erases it.
:::

Pass a custom Console to control where above-display output goes:

```typescript silent
const myConsole = new Console();
const live = new Live(renderable, { console: myConsole });
```

On a console that is not interactive — a file, a pipe, a CI log — `Live` draws nothing while it runs. What you print through `live.console` is written as plain lines, and the frame is written once, when `stop()` is called; a `transient` display writes no frame at all. The alternate screen is not entered there either, and the frame is printed through the console like anything else, so a recording or a capture holds it. A console is interactive when it writes to a terminal whose `TERM` is not `dumb` or `unknown`, unless `forceInteractive` says otherwise — and the console a `Live` makes when you pass none detects this, so a program piped to a file writes plain output without being told.

## One Live owns the terminal

Only one `Live` may be running at a time. Starting a second one on the same console while the first is still going throws; starting it on another console that writes to the same terminal corrupts both displays.

Each `Live` remembers how many lines it drew last and, on every refresh, moves that many lines up from wherever the cursor currently sits and paints the new frame over them. It has no idea a `Live` on another console wrote anything. So the second display's lines sit inside the region the first one is about to erase, and the first one redraws its own content on top of them. What you see is one display's content, twice.

To show several renderables in one live region, put them in a `Group` and wrap that in a single `Live`:

```typescript live
import { Group, Panel, Progress } from "@promptctl/rich-js";

const live = new Live(undefined, { console });
const status = new Panel("[bold]Starting[/]", { borderStyle: "cyan" });
const progress = new Progress({ drawnBy: live });

live.update(new Group(status, progress));
live.start();
try {
  await doWork(progress);
} finally {
  live.stop();
}
```

The `Group` renders its members in order, and the one `Live` counts every line they produce — so each redraw covers the whole region. The `Progress` is made for the `Live` that draws it, with [`drawnBy`](/progress#drawn-by-another-host), so its tasks are timed on that `Live`'s frames.
