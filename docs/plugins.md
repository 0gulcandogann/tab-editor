# Writing a tab.editor plugin

A plugin adds features to tab.editor without touching the editor's code: a command, a keyboard shortcut,
a panel on the right, a new export format, or a way to open other files. Plugins see one small API,
[`src/plugins/api.ts`](../src/plugins/api.ts), and nothing else. That API is versioned (`API_VERSION = 1`).

## The shape of a plugin

```ts
import type { Plugin } from '../api'

export const myPlugin: Plugin = {
  id: 'my-plugin',          // lower case letters, digits, '-' and '.'
  name: 'My plugin',        // shown to the user, e.g. in error messages
  version: '1.0.0',
  apiVersion: 1,            // optional; a plugin that needs a newer API is not loaded
  activate(ctx) {
    // register everything here
  },
}
```

`activate` may be `async`. If it throws, everything the plugin registered so far is removed and the
user sees a short message. The editor and the other plugins keep working.

## What `ctx` offers

| Member | What it does |
| --- | --- |
| `ctx.apiVersion` | The API version of the running editor. |
| `ctx.commands.register(id, title, run)` | Adds a command. It shows in the `Ctrl+K` palette. The id must start with `<plugin id>.`. |
| `ctx.keybindings.add(key, commandId)` | Binds a shortcut such as `'Ctrl+Alt+T'` to one of your commands. It must use Ctrl or Alt, and cannot take a shortcut the editor or another plugin already uses. Register the command first. |
| `ctx.panels.register({ id, title, mount })` | Adds a collapsible panel to the right side. `mount(el)` runs the first time the user opens it. It may return a cleanup function, which runs when the editor closes. |
| `ctx.score.get()` | A copy of the song. Changing the copy changes nothing. |
| `ctx.score.apply(edits)` | Changes the song with the editor's own edits. All of them apply as **one undo step**, or none do: an invalid list throws `PluginEditError`. |
| `ctx.selection.get()` | The selected bars as `{ measureIds }` in reading order, or `null`. |
| `ctx.events.on('scoreChanged' \| 'selectionChanged', fn)` | Calls `fn` after every change. Returns a function that stops it. A listener may read the song but not change it: `score.apply` inside a listener throws, so plugins cannot loop. |
| `ctx.exporters.register({ id, title, extension, mime, export })` | Adds an entry to the **export** menu. `export(score)` returns a string or a Blob, which is downloaded as `<song name><extension>`. Extensions look like `.txt`. |
| `ctx.importers.register({ id, title, extensions, import })` | Lets **Open…** read other files. `import(text)` returns a song, which is checked like a `.tabe` file before it opens. |
| `ctx.notify(message)` | Shows a short message, e.g. "Copied". |
| `ctx.editor?.cursorSection()` | The section and the placement (one appearance of it in the song) under the cursor, as `{ sectionId, placementId }`, or `null`. |
| `ctx.editor?.reveal(sectionId)` | Moves the cursor to the first bar of that section. |
| `ctx.ai?` | The AI the user set up in **AI settings**: `status()`, `run({ prompt, images, schema }, { signal })` and `openSettings()`. It exists only in the desktop app and only for the plugins that ship with tab.editor, because a request can cost the user money. `run` resolves with the answer as JSON matching `schema`, or rejects with a message for the user. |

`editor` and `ai` are optional: check that they are there before using them.

## Changing the song

`ctx.score.apply` takes a list of named edits, the same ones the editor uses for every key press.
The full list, with its fields, is the `Edit` type in [`src/core/edits.ts`](../src/core/edits.ts). The most useful:

- `setNote`, `clearNote`, `setDuration`, `insertBeat`, `deleteBeat` — single notes and beats;
- `toggleNoteFlag`, `toggleSlide`, `toggleBend`, `togglePalmMute` — techniques;
- `addSection`, `renameSection`, `placeSection`, `setRepeat` — the song's structure;
- `replaceMeasures` — "write these bars here": replaces a range of a section's bars with new ones in one step.
  This is the bulk path for plugins that generate tab, such as AI plugins.

Every result is checked with the same rules as a `.tabe` file, and the checked copy is what gets stored (unknown fields are dropped, missing `notes` become `[]`). For example, a fret above 24, a bar used in two places,
or an empty section are refused, and the song is left exactly as it was.

## Rules

- Ids of commands, panels, exporters and importers start with `<plugin id>.`.
- Shortcuts match the physical key, so `Alt+T` also works on a Mac (where Option+T types `†`). Shift variants of the editor's shortcuts are taken too.
- Plugins start side by side: a slow `activate` (one that waits for the network, say) does not hold back the others.
- An error thrown by your plugin (in `activate`, a command, a panel, an exporter, an importer or an event listener)
  becomes a message like `My plugin: <error message>`. It never stops the editor.
- Do not reach into the page outside the element your panel gets.

## Adding a built-in plugin

1. Create `src/plugins/<name>/index.ts` that exports your `Plugin`.
2. Import only from `../api` (and your own files).
3. Add it to the list in [`src/plugins/index.ts`](../src/plugins/index.ts).

Loading plugins from a URL is not supported yet. It will come together with a permission prompt, because plugins run inside the page.
In the desktop app the page can also read and write any file the user can (that is how Open and Save work), so a plugin from a URL would get the same reach; that prompt must cover it.

## Walk-through: "Export as text tab"

[`src/plugins/textTab`](../src/plugins/textTab) is the reference plugin:

- `textTab.ts` turns a song into classic ASCII tab (`e|-0-3-5-|`). It is a plain function of the song, so it is easy to test.
- `index.ts` registers three things:
  - an **exporter** (`.txt`), which adds "Text tab (.txt)" to the export menu;
  - a **command**, "Copy as text tab", which copies the text and calls `ctx.notify`;
  - a **panel**, "Text tab", which shows a live preview: it draws once on `mount` and again on every `scoreChanged`, and returns the
    unsubscribe function as its cleanup.
