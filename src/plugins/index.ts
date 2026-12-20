import type { Plugin } from './api'
import { textTabPlugin } from './textTab'

/** Plugins that ship with tab.editor. Add a built-in plugin by importing it here. */
export const builtinPlugins: Plugin[] = [textTabPlugin].map(p => ({ ...p, builtin: true }))
