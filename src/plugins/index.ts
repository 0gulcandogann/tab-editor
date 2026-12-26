import type { Plugin } from './api'
import { riffsPlugin } from './riffs'
import { tabFromImagePlugin } from './tabFromImage'
import { textTabPlugin } from './textTab'

/** Plugins that ship with tab.editor. Add a built-in plugin by importing it here. */
export const builtinPlugins: Plugin[] = [riffsPlugin, textTabPlugin, tabFromImagePlugin].map(p => ({ ...p, builtin: true }))
