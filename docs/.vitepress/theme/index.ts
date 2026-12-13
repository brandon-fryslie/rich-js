/// <reference types="vite/client" />
import DefaultTheme from 'vitepress/theme'
import { inBrowser, withBase, type Theme } from 'vitepress'
import { defineAsyncComponent, h } from 'vue'
import './code-font.css'
import './custom.css'
import './workflows.css'
import { trackDevicePixelRatio } from './device-pixel-ratio.js'
import { GuideTools, InstallCommand } from './GuideTools.js'
import RichExample, { RichDemo, RichPlayground } from './RichExample.js'

const RichShowcase = defineAsyncComponent(() => import('./RichShowcase.js'))

export default {
  extends: DefaultTheme,
  // The landing page's hero shows rich-js running, beside its text and buttons.
  // `home-hero-image` is filled only by the home layout, so no other page draws it.
  Layout: () => h(DefaultTheme.Layout, null, {
    'home-hero-info-before': () => h(InstallCommand),
    'home-hero-actions-after': () => h('p', { class: 'rich-credit' }, [
      'rich-js began as a TypeScript port of ',
      h('a', { href: 'https://github.com/Textualize/rich' }, 'Python Rich'),
      '. The Rich project is unaffiliated with rich-js and does not endorse it. ',
      h('a', { href: withBase('/python-rich') }, 'Our roots and feature comparison →'),
    ]),
    'home-hero-image': () => h(RichShowcase),
    'doc-before': () => h(GuideTools),
  }),
  enhanceApp({ app }) {
    if (inBrowser) trackDevicePixelRatio(document.documentElement)
    // Not async: nearly every page has one, and it is the page's own card
    // until a reader edits it. What editing needs it loads itself. The
    // playground and a demo's page are the same card, so they come with it.
    app.component('RichExample', RichExample)
    app.component('RichPlayground', RichPlayground)
    app.component('RichDemo', RichDemo)
  },
} satisfies Theme
