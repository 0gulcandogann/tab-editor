# tab.editor

An open-source, plain music tab editor for writing down riffs quickly and cleanly — for example the ones you see in short videos online. It is for writing and editing, not listening: standard notation is drawn above the tab (like Guitar Pro), entry is keyboard-first, and the engine (model, layout, rendering) is built from scratch. The core stays small; everything else — a YouTube panel, AI "tab from screenshot", file formats — is meant to arrive as plugins anyone can write.

Status: the editor works end to end: tab with standard notation, sections, selection and copy/paste, `.tabe` files with autosave, SVG/PNG/print export, a plugin API with a `Ctrl+K` command palette, and a desktop app for Windows. See `docs/superpowers/specs/` for the design and [docs/plugins.md](docs/plugins.md) to write a plugin.

## Development

```bash
npm install
npm run dev        # start the app
npm test           # run tests
npm run typecheck  # type-check
npm run build      # production build
```

## Desktop app (Windows, macOS, Linux)

The same app, packaged with [Tauri](https://tauri.app): its own window, native Open/Save dialogs, `.tabe` files open on double-click, and it works offline. On Windows the title bar is see-through (Acrylic); on macOS the system's window buttons sit in the app's title bar; on Linux the system's window frame is used.

**Download:** installers for all three systems are attached to the [Releases](../../releases) page — `.exe` (Windows), `.dmg` (macOS, Apple Silicon and Intel), `.deb` and `.AppImage` (Linux). They are built by GitHub Actions (`.github/workflows/desktop.yml`) when a version tag such as `v0.2.0` is pushed.

The apps are not code-signed yet:
- **Windows:** SmartScreen may warn about an unknown publisher: *More info → Run anyway*.
- **macOS:** if macOS says the app is damaged or from an unidentified developer, run `xattr -cr "/Applications/tab.editor.app"` once, or right-click the app and choose *Open*.
- **Linux:** make the AppImage executable (`chmod +x tab.editor_*.AppImage`) or install the `.deb`.

**Build it yourself** — needs [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system (Visual Studio C++ Build Tools on Windows, Xcode Command Line Tools on macOS, WebKitGTK on Linux):

```bash
npm run desktop:dev    # run the desktop app against the dev server
npm run desktop:build  # build the installer into src-tauri/target/release/bundle/
```

## License

MIT
