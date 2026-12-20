import type { Plugin } from '../api'
import { toTextTab } from './textTab'

/**
 * "Export as text tab": the reference plugin. It uses only the public API in ../api.ts —
 * an exporter, a command and a live panel. See docs/plugins.md for a walk-through.
 */
export const textTabPlugin: Plugin = {
  id: 'text-tab',
  name: 'Export as text tab',
  version: '1.0.0',
  apiVersion: 1,
  activate(ctx) {
    ctx.exporters.register({
      id: 'text-tab.txt',
      title: 'Text tab (.txt)',
      extension: '.txt',
      mime: 'text/plain',
      export: score => toTextTab(score),
    })

    ctx.commands.register('text-tab.copy', 'Copy as text tab', async () => {
      await navigator.clipboard.writeText(toTextTab(ctx.score.get()))
      ctx.notify('Copied as text tab')
    })

    ctx.panels.register({
      id: 'text-tab.preview',
      title: 'Text tab',
      mount(el) {
        const pre = document.createElement('pre')
        pre.className = 'text-tab'
        el.append(pre)
        const show = () => { pre.textContent = toTextTab(ctx.score.get(), { width: 60 }) }
        show()
        return ctx.events.on('scoreChanged', show)
      },
    })
  },
}
