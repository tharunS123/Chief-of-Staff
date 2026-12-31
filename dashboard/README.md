# Chief of Staff — Mission Control

A colony that shows which agents are working, which are stuck and what needs you. It has two data sources behind one snapshot contract (`schemaVersion: '1.0'`):

- **Demo Replay** (opens first): two sample runs you can play step by step.
- **Live Watcher**: a read-only Node server on `127.0.0.1:4174`, reached through `/api`. It reads your local Claude Code and Antigravity sessions from every project, and labels each with its own project and branch. Live never falls back to demo data: with no watcher running, it says so and tells you how to start it.

The dashboard only shows things. Answer questions in the Claude Code or Antigravity session itself.

## Views

- **3D** (default): rendered buildings you can orbit.
- **Diorama**: the same buildings in a flat 2D view.
- **Mesh**: plain 3D shapes.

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

To run a second watcher, set the same `COS_WATCHER_PORT` for `start:server` and `dev`.

## Keyboard

- `Esc` closes one thing at a time: session list, enlarged image, gallery, details, task sheet (phones), then the task card. With nothing open, it resets the view.
- `Space` plays or pauses Demo Replay, unless a button, list or field has focus. It does nothing extra in Live.
- `Tab` goes through the top bar, the status message, the sidebar, the task card and then the buildings.
- `Left` and `Right` step through images in the gallery.

## Styling

Panel colours are the `hud-*` tokens in `tailwind.config.js`. Tailwind drops a class it doesn't know without a warning, so `src/__tests__/opacityClasses.test.ts` fails if any opacity class in `src/` produces no CSS.
