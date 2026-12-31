# Chief of Staff — Mission Control

Interactive 3D hexagonal colony visualizing Chief of Staff orchestration in two modes behind a single snapshot contract (`schemaVersion: '1.0'`):

- **Demo Replay** (default on first load or when the local watcher is offline): Deterministic playback of two curated Chief of Staff scenarios (`demo-onboarding` and `demo-full-build`).
- **Live Watcher**: Read-only Node ESM server (`127.0.0.1:4174`) proxied via `/api` that streams specialist manifests, Antigravity transcripts, optional Claude Code logs, and read-only `git` metadata.

## Commands

```bash
npm install
npm run dev           # Start Vite dev server on http://localhost:5173
npm run start:server  # Start read-only Live Watcher on http://127.0.0.1:4174
npm run typecheck     # Type-check app and Vite config
npm run test          # Run frontend Vitest unit & component tests
npm run test:server   # Run watcher node:test contract tests
npm run build         # Production build to dist/
```

## Keyboard Shortcuts

- `Esc` — Close inspector drawer or reset camera/task selection
- `Space` — Toggle Demo Replay play / pause (when not focused in an input)
