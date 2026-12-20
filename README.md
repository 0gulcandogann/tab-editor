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

## Desktop app (Windows)

The same app, packaged with [Tauri](https://tauri.app): its own window, native Open/Save dialogs, `.tabe` files open on double-click, and it works offline.

Needs [Rust](https://rustup.rs) and the Visual Studio C++ Build Tools (WebView2 ships with Windows 11).

```bash
npm run desktop:dev    # run the desktop app against the dev server
npm run desktop:build  # build the installer: src-tauri/target/release/bundle/nsis/*-setup.exe
```

The installer is per user (no admin rights). It is not code-signed, so Windows may warn about an unknown publisher the first time.

## License

MIT
