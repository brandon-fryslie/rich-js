/*
 * The sidebar regions that are backed by a `docs/*.md` file.
 *
 * These live apart from `config.ts` because two readers need them and only one
 * of them can afford that file. `config.ts` loads the docs build at module
 * load — the example pipeline, and the demo list read off `examples/` — none of
 * which the unit suite should pay to import. The regions themselves are data
 * and read nothing, so the reachability gate can import them directly.
 * [LAW:effects-at-boundaries] The reads stay in `config.ts`; what is merely
 * data moves to where both callers can reach it.
 *
 * [LAW:one-source-of-truth] This is the site's only list of guide pages.
 * `config.ts` composes these regions into the sidebar and derives the Guide
 * nav's `activeMatch` from `guideSidebar`; `test/docs/page-reachability.test.ts`
 * asserts they name exactly the pages on disk. Nothing re-states the list.
 *
 * The Demos region is deliberately not here. It is derived from `examples/`
 * (`demoNames`, demo-entry.ts) and its links are dynamic routes rather than `docs/*.md` files, so
 * keeping it in `config.ts` leaves this side of the reachability comparison
 * with nothing to exclude: every region below names pages that exist on disk.
 * The disk side turns the same tab away by name — `NOT_PAGES` in
 * `test/docs/pages.ts`, with its reason attached — because a recursive scan
 * finds `docs/demos/` whether or not this file mentions it.
 */

export interface SidebarItem {
  readonly text: string
  readonly link: string
}

export interface SidebarGroup {
  readonly text: string
  // Mutable, because VitePress's own `DefaultTheme.SidebarItem` declares it
  // that way and `config.ts` spreads these groups straight into the theme
  // config. A `readonly` array here would be a shape VitePress cannot accept.
  readonly items: SidebarItem[]
}

export const guideSidebar: SidebarGroup[] = [
  {
    text: 'Getting Started',
    items: [
      { text: 'Introduction', link: '/introduction' },
      { text: 'It started with a status line', link: '/status-line' },
      { text: 'Our roots in Python Rich', link: '/python-rich' },
      { text: 'Build a terminal tool', link: '/terminal-tools' },
      { text: 'Build a request inspector', link: '/request-logs' },
      { text: 'Coming from chalk, boxen, cli-table3, ora', link: '/coming-from-chalk' },
      { text: 'Console', link: '/console' },
      { text: 'Styles', link: '/style' },
      { text: 'Markup', link: '/markup' },
      { text: 'Markup Plugin Tags', link: '/markup-tags' },
    ],
  },
  {
    text: 'Text & Data',
    items: [
      { text: 'Rich Text', link: '/text' },
      { text: 'Right-to-Left Text', link: '/right-to-left' },
      { text: 'Control Codes', link: '/control-codes' },
      { text: 'Highlighting', link: '/highlighting' },
      { text: 'Pretty Printing', link: '/pretty' },
    ],
  },
  {
    text: 'Renderables',
    items: [
      { text: 'Panel', link: '/panel' },
      { text: 'Tables', link: '/tables' },
      { text: 'Tree', link: '/tree' },
      { text: 'Columns', link: '/columns' },
      { text: 'Strip + Separator', link: '/strip' },
      { text: 'Group', link: '/group' },
      { text: 'Padding', link: '/padding' },
      { text: 'Viewport', link: '/viewport' },
    ],
  },
  {
    text: 'Live & Animation',
    items: [
      { text: 'Progress Bars', link: '/progress' },
      { text: 'Live Display', link: '/live' },
      { text: 'Animation', link: '/animation' },
      { text: 'Frame scheduling lab', link: '/frame-scheduling' },
      { text: 'Easing & Phases', link: '/easing' },
      { text: 'Frames', link: '/frames' },
      { text: 'Effects', link: '/effects' },
      { text: 'Effects Playground', link: '/effects-playground' },
      { text: 'Layout', link: '/layout' },
    ],
  },
  {
    text: 'Interactive',
    items: [
      { text: 'Terminal Apps', link: '/app' },
      { text: 'Terminal Features', link: '/terminal-features' },
      { text: 'Widgets', link: '/widgets' },
    ],
  },
  {
    text: 'Color & Theming',
    items: [
      { text: 'Theme Adjustment', link: '/adjust' },
      { text: 'Contrast & Accessibility', link: '/contrast' },
      { text: 'Text on a Ground', link: '/text-on' },
    ],
  },
  {
    text: 'Source & Files',
    items: [
      { text: 'Syntax Highlighting', link: '/syntax' },
      { text: 'Markdown', link: '/markdown' },
      { text: 'Tracebacks', link: '/traceback' },
    ],
  },
  {
    text: 'Integrations',
    items: [
      { text: 'Template Bindings', link: '/template-bindings' },
      { text: 'Prompts', link: '/prompt' },
    ],
  },
]

// Protocol is its own nav tab, not a Guide page, so it sits outside
// `guideSidebar` and stays out of the derived `activeMatch` pattern. Folding it
// in would light up both tabs at once on `/protocol`.
export const advancedSidebar: SidebarGroup[] = [
  {
    text: 'Advanced',
    items: [{ text: 'Renderable Protocol', link: '/protocol' }],
  },
]

// The Playground is its own nav tab too, and the same argument keeps it out
// of `guideSidebar`. Its page runs full width, without the sidebar; this entry
// is what reaches it from every other page.
export const playgroundSidebar: SidebarGroup[] = [
  {
    text: 'Experiment',
    items: [{ text: 'Playgrounds', link: '/playground' }],
  },
]

/** Every page-backed sidebar region, in the order the sidebar shows them. */
export const pageSidebarRegions: readonly SidebarGroup[] = [
  ...guideSidebar,
  { text: 'For agents', items: [{ text: 'For coding agents', link: '/agents' }] },
  ...advancedSidebar,
  ...playgroundSidebar,
]
