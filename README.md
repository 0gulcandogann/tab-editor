# tab.editor

An open-source, plain music tab editor for writing down riffs quickly and cleanly — for example the ones you see in short videos online. It is for writing and editing, not listening: standard notation is drawn above the tab (like Guitar Pro), entry is keyboard-first, and the engine (model, layout, rendering) is built from scratch. The core stays small; everything else — a YouTube panel, AI "tab from screenshot", file formats — is meant to arrive as plugins anyone can write.

Status: early skeleton (M1). See `docs/superpowers/specs/` for the design.

## Development

```bash
npm install
npm run dev        # start the app
npm test           # run tests
npm run typecheck  # type-check
npm run build      # production build
```

## License

MIT
