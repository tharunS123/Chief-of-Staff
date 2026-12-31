# Chief of Staff Mission Control — Technical Architecture Spec

**Status:** Implementation-ready contract v1.0  
**Scope:** Self-contained `dashboard/` app (no changes to existing root repo files).  
**Primary owners:** `frontend-developer` (`dashboard/src/**`), `watcher-engineer` (`dashboard/server/**`).

## 1. System Overview & Runtime Baseline

Mission Control visualizes Chief of Staff orchestration as an interactive 3D colony inspired by Bot Crossing: a central lander for `chief-of-staff`, a ring of specialist buildings around it, animated worker bots moving along brief/report paths, a task card, and a right-hand sidebar.

- **Two data modes behind one snapshot shape:**
  1. **Demo Replay (default on first load):** Zero-dependency deterministic client playback of two curated Chief of Staff scenarios.
  2. **Live Watcher:** Read-only local Node ESM server (`127.0.0.1:4174`) scanning specialist manifests, Antigravity transcripts, optional Claude Code logs, and read-only `git` metadata. Never falls back to demo data.
- **Frontend stack:** Vite + React 18/19 + TypeScript + Tailwind CSS + Three.js (`@react-three/fiber`, `@react-three/drei`, `three`) + `lucide-react`.
- **Backend stack:** Pure Node.js 20+ ESM using only built-ins (`node:http`, `node:fs`, `node:path`, `node:child_process`, `node:test`). Zero npm dependencies inside `dashboard/server/`.
- **Repo baseline:** Existing repo files (`agents/*.md`, `chief-of-staff/SKILL.md`, `README.md`, `PROMPT_MODEL.md`, `scripts/ci.sh`) are strictly read-only.

```mermaid
flowchart LR
  subgraph FS["Local Read-Only Sources"]
    Manifests["Repo & user agent manifests\n.claude/agents, .agents/agents, agents/, ~/.claude/agents"]
    AG["Antigravity transcripts\n~/.gemini/antigravity/brain/<id>/.../transcript.jsonl"]
    CC["Claude Code logs (optional)\n~/.claude/projects/*/*.jsonl"]
    Git["git status --short\ngit log --oneline -5"]
  end

  subgraph Server["dashboard/server (Node ESM, 127.0.0.1:4174)"]
    HTTP["server.mjs\nREST + SSE Router"]
    Watcher["watcher.mjs\nIncremental Tail + Watch"]
    Parsers["parsers/\nfrontmatter, antigravity, claude, git"]
    Redact["redact.mjs\nSecrets & ~/ Paths"]
  end

  subgraph Client["dashboard/src (Vite + React + R3F)"]
    Proxy["Vite /api proxy"]
    Store["useMissionStore\nMode: demo | live"]
    Demo["demo/scenarios.ts\nDeterministic Replay Engine"]
    Scene["scene/\nColony + Bots + Camera"]
    HUD["hud/\nTask Card + Right Sidebar"]
  end

  Manifests --> Parsers
  AG --> Watcher
  CC --> Watcher
  Git --> Parsers
  Watcher --> Parsers --> Redact --> HTTP
  HTTP <-->|"REST + SSE (/api/*)"| Proxy <--> Store
  Demo --> Store
  Store --> Scene
  Store --> HUD
```

```mermaid
sequenceDiagram
  participant UI as Frontend (useMissionStore)
  participant API as Watcher (127.0.0.1:4174)
  participant FS as transcript.jsonl / git

  UI->>API: GET /api/health
  alt Watcher reachable
    API-->>UI: 200 { ok: true, mode: "live", ... }
    UI->>API: GET /api/sessions
    API-->>UI: 200 { sessions: [...] }
    UI->>API: GET /api/snapshot?sessionId=<id>
    API-->>UI: 200 MissionControlSnapshot (rev N)
    UI->>API: GET /api/events?sessionId=<id> (EventSource)
    API-->>UI: event: snapshot (initial)
    loop File change / 15s keepalive
      FS-->>API: new JSONL bytes (offset..EOF)
      API->>API: parse + redact + bump rev
      API-->>UI: event: delta (MissionEvent) / : keepalive
    end
  else Watcher unreachable (ECONNREFUSED / timeout)
    UI->>UI: Stay in Live, show offline banner, retry, offer Demo Replay
  end
```

## 2. Module Boundaries & File Ownership Matrix

| Path | Owner | Responsibility | Must NOT touch |
| --- | --- | --- | --- |
| `docs/architecture/specs/mission-control.md` | `systems-architect` | Canonical contract shared by both engineers. | — |
| `dashboard/package.json`, `dashboard/vite.config.ts`, `dashboard/tsconfig*.json`, `dashboard/index.html`, `dashboard/tailwind.config.*` | `frontend-developer` | Build tooling, `/api` proxy to `127.0.0.1:4174`, npm scripts (`dev`, `build`, `test`, `test:server`). | `dashboard/server/**`, root repo files |
| `dashboard/src/types/mission.ts` | `frontend-developer` | Exact TypeScript interfaces from Section 3. | — |
| `dashboard/src/demo/**` | `frontend-developer` | Scenario 1 & Scenario 2 fixtures + playback clock/scrubber. | `dashboard/server/**` |
| `dashboard/src/scene/**` | `frontend-developer` | The colony in its three views (3D, Diorama, Mesh): landscape, lander, specialist buildings, bots, paths, camera rig. | `dashboard/server/**` |
| `dashboard/src/scene/placement.ts` | `frontend-developer` | Where every building stands, by agent name (Section 6.1). | `dashboard/server/**` |
| `dashboard/src/scene/colonyModel.ts` | `frontend-developer` | Turns a snapshot into buildings: agent, place and its most urgent unarchived task. | `dashboard/server/**` |
| `dashboard/src/scene/framing.ts` | `frontend-developer` | Camera angle and the closest distance that fits the colony in the free area. | `dashboard/server/**` |
| `dashboard/src/scene/viewInsets.ts` | `frontend-developer` | `ViewInsets`: the space the HUD covers at each edge. | `dashboard/server/**` |
| `dashboard/src/scene/useViewport.ts` | `frontend-developer` | Element size and stable insets for the views. | `dashboard/server/**` |
| `dashboard/src/scene/useCameraCommand.ts` | `frontend-developer` | Moves the camera only on a new `focusNonce`. | `dashboard/server/**` |
| `dashboard/src/scene/spring.ts` | `frontend-developer` | Eases camera moves without overshoot. | `dashboard/server/**` |
| `dashboard/src/scene/botMotion.ts` | `frontend-developer` | Where a bot is and what it does for each status, shared by 3D and Diorama. | `dashboard/server/**` |
| `dashboard/src/scene/statusLook.ts` | `frontend-developer` | Status or agent colour for rings and paths, shared by 3D and Diorama. | `dashboard/server/**` |
| `dashboard/src/scene/ColonyLabels.tsx` | `frontend-developer` | Name labels and `QUESTIONS` beacons, kept on their buildings. | `dashboard/server/**` |
| `dashboard/src/scene/artMetrics.ts` | `frontend-developer` | Size and ground point of each cutout. | `dashboard/server/**` |
| `dashboard/src/scene/useCutoutTextures.ts` | `frontend-developer` | Loads and frees the cutout textures for 3D. | `dashboard/server/**` |
| `dashboard/src/scene/sceneShaders.ts` | `frontend-developer` | Materials and shaders for 3D. | `dashboard/server/**` |
| `dashboard/src/scene/duskBackdrop.ts` | `frontend-developer` | Dusk gradient behind the views. | `dashboard/server/**` |
| `dashboard/src/scene/eagerResizeObserver.ts` | `frontend-developer` | Starts the renderer even while the page is hidden. | `dashboard/server/**` |
| `dashboard/src/hud/**` | `frontend-developer` | Top bar, status banner, sidebar, task card, details, gallery. Behaviour and copy: `docs/ux/mission-control.md`. | `dashboard/server/**` |
| `dashboard/src/hud/missionStatus.ts` | `frontend-developer` | "Needs you" text, status button message, and which banner shows. | `dashboard/server/**` |
| `dashboard/src/hud/layout.ts` | `frontend-developer` | Breakpoints, card shape and the insets passed to the views. | `dashboard/server/**` |
| `dashboard/src/hud/keyboard.ts` | `frontend-developer` | `Esc` order, `Space` rule, focus trap and focus return. | `dashboard/server/**` |
| `dashboard/src/hud/sessions.ts` | `frontend-developer` | Session titles, badges, grouping and order. | `dashboard/server/**` |
| `dashboard/src/hud/useAnnouncer.ts` | `frontend-developer` | Text for the one screen-reader live region. | `dashboard/server/**` |
| `dashboard/src/hud/ui.tsx` | `frontend-developer` | Shared buttons, thumbnails, badges and relative times. | `dashboard/server/**` |
| `dashboard/src/hud/StatusButton.tsx` | `frontend-developer` | The one-line status shown while the sidebar is closed. | `dashboard/server/**` |
| `dashboard/src/hud/SessionPicker.tsx` | `frontend-developer` | The Live session list. | `dashboard/server/**` |
| `dashboard/src/hud/NeedsYou.tsx` | `frontend-developer` | Tasks waiting for the user, with their question or reason. | `dashboard/server/**` |
| `dashboard/src/hud/TaskList.tsx` | `frontend-developer` | Task rows with their loading, empty and error states. | `dashboard/server/**` |
| `dashboard/public/renders/**` | `frontend-developer` | Artwork. The app loads only the `.webp` files; `cutouts/` holds the transparent versions. | `dashboard/server/**` |
| `dashboard/src/lib/api.ts`, `dashboard/src/lib/useMissionStore.ts` | `frontend-developer` | REST fetch with timeout, SSE reconnect backoff, snapshot/delta reducer. | `dashboard/server/**` |
| `dashboard/server/server.mjs` | `watcher-engineer` | HTTP server on `127.0.0.1:4174`, route dispatch, host check, SSE hub + heartbeat. | `dashboard/src/**`, `dashboard/package.json` |
| `dashboard/server/watcher.mjs` | `watcher-engineer` | Directory scanning, `fs.watch` + polling fallback, byte-offset JSONL tailing, rev counter. | `dashboard/src/**` |
| `dashboard/server/parsers/*.mjs` | `watcher-engineer` | `frontmatter.mjs`, `antigravity.mjs`, `claude.mjs`, `git.mjs`, `builder.mjs`. | `dashboard/src/**` |
| `dashboard/server/parsers/text.mjs` | `watcher-engineer` | Cleans prompts and titles, and splits briefs and reports into sections. | `dashboard/src/**` |
| `dashboard/server/parsers/ledger.mjs` | `watcher-engineer` | The task lifecycle both log parsers share: launch, report, failure, new round. | `dashboard/src/**` |
| `dashboard/server/parsers/project.mjs` | `watcher-engineer` | Works out each session's project and branch. | `dashboard/src/**` |
| `dashboard/server/redact.mjs` | `watcher-engineer` | Secret scrubbing, home-path shortening, string truncation caps. | `dashboard/src/**` |
| `dashboard/server/tests/*.test.mjs` | `watcher-engineer` | `node --test` unit & HTTP/SSE contract tests using temp fixtures. | `dashboard/src/**` |

**Contract drift rule:** Both engineers implement against Sections 3–5 verbatim. `dashboard/server/tests/contract.test.mjs` asserts every required key and enum value emitted by `/api/snapshot`, `/api/sessions`, `/api/health`, and `/api/events`.

## 3. Core TypeScript Contracts (`dashboard/src/types/mission.ts`)

```ts
export type ModeSource = 'demo' | 'live';
export type WorkflowPhase = 'orient' | 'clarify' | 'plan' | 'delegate' | 'questions' | 'verify' | 'close-out';
export type DiscoveryTier = 'project' | 'user' | 'bundled' | 'other';
export type JobSize = 'question' | 'small' | 'medium' | 'large';
export type AgentColor = 'purple' | 'cyan' | 'green' | 'orange' | 'yellow' | 'blue' | 'red' | 'pink' | 'slate';
export type TaskStatus = 'queued' | 'briefing' | 'working' | 'blocked' | 'verifying' | 'returning' | 'done' | 'partial';
export type ReportStatus = 'done' | 'partial' | 'blocked';

export interface AgentSpec {
  name: string;
  description: string;
  disallowedTools: string[];
  color: AgentColor;
  tier: DiscoveryTier;
  isHub: boolean; // true only for 'chief-of-staff'
  sourcePath: string; // repo-relative or '~/...' redacted path
  sectorIndex: number; // 0 = hub, 1..n = roster order; does not decide where a building stands
}

export interface DoneWhenCheck {
  id: string;
  label: string;
  state: 'pending' | 'pass' | 'fail';
  evidence?: string;
}

export interface BriefSpec {
  goal: string;
  context: string[];
  create: string[];
  doneWhen: DoneWhenCheck[];
  constraints: string[];
  ifBlocked: string;
}

export interface ReportBack {
  status: ReportStatus;
  createdOrChanged: string[];
  howToVerify: string;
  assumptions: string[];
  questions: string[];
  proposedDeletions: string[];
  reportedAt: string; // ISO-8601
}

export interface TaskNode {
  id: string;
  title: string;
  agentName: string;
  agentId: string; // session-scoped invocation id (needed for send-back)
  status: TaskStatus;
  phase: WorkflowPhase;
  dependsOn: string[];
  deliverables: string[];
  progress: number; // 0..100 integer
  round: number; // send-back round count: 0 = initial, max 2 before user escalation
  escalated: boolean; // true when round >= 2 and issue persists
  startedAt: string | null; // ISO-8601
  updatedAt: string; // ISO-8601
  completedAt: string | null;
  elapsedMs: number;
  brief: BriefSpec;
  reportBack: ReportBack | null;
  blockedQuestion?: string; // concise summary when status === 'blocked'
  archived: boolean; // UI-only archive toggle or close-out flag
}

export interface GitSummary {
  branch: string | null;
  statusShort: string[]; // capped at 50 lines, redacted
  recentCommits: string[]; // up to 5 from `git log --oneline -5`
  available: boolean;
}

export interface RunSession {
  id: string; // safe slug matching /^[a-zA-Z0-9_-]{1,80}$/
  label: string;
  source: 'demo' | 'antigravity' | 'claude';
  repoName: string; // the session's own project
  repoPathRedacted: string; // '~/Developer/Chief-of-Staff' etc.; '' when the log does not say
  prompt: string;
  jobSize: JobSize;
  phase: WorkflowPhase;
  startedAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
  clarifyingQuestions: string[];
  clarifyingAnswers: string[];
  activeAgentCount: number; // max concurrent specialists (CoS caps at 3)
  totalAgentRuns: number; // CoS asks user before > 6
  git: GitSummary; // other projects: branch from the log only, no status/commits, available: false
}

export interface MissionEvent {
  seq: number; // monotonically increasing per session
  sessionId: string;
  timestamp: string; // ISO-8601
  kind: 'snapshot' | 'phase_changed' | 'task_updated' | 'agent_dispatched' | 'question_raised' | 'question_answered' | 'send_back' | 'report_received' | 'session_updated' | 'warning';
  phase: WorkflowPhase;
  taskId?: string;
  agentName?: string;
  summary: string; // redacted, <= 180 chars
  payload?: Partial<TaskNode> & { git?: GitSummary; skippedLines?: number };
}

export interface MissionControlSnapshot {
  schemaVersion: '1.0';
  mode: ModeSource;
  revision: number; // bumps on any snapshot mutation
  generatedAt: string; // ISO-8601
  session: RunSession;
  agents: AgentSpec[]; // always includes chief-of-staff at sectorIndex 0
  tasks: TaskNode[]; // authoritative ledger (task -> agent -> deliverables -> status)
  recentEvents: MissionEvent[]; // newest last, capped at 100
  warnings: string[]; // non-fatal parse/missing-source notices
  counts: {
    working: number; // briefing + working + returning
    blocked: number;
    verifying: number;
    done: number; // done + partial
    queued: number;
  };
}

export interface HealthResponse {
  ok: true;
  schemaVersion: '1.0';
  pid: number;
  uptimeMs: number;
  watchedRepoRedacted: string;
  sources: { manifests: 'ok' | 'empty' | 'missing'; antigravity: 'ok' | 'empty' | 'missing'; claude: 'ok' | 'empty' | 'missing'; git: 'ok' | 'unavailable' };
  sessionCount: number;
}

export interface SessionSummary {
  id: string;
  label: string;
  source: 'antigravity' | 'claude';
  phase: WorkflowPhase;
  updatedAt: string;
  taskCount: number;
  blockedCount: number;
  repoName: string; // the session's OWN project, not necessarily the watched repo
  repoPathRedacted: string; // '~/Developer/Other' etc.; '' when the log does not say
  branch: string | null; // last branch in the session's log; null when unknown or detached
  isWatchedRepo: boolean; // true when the session ran inside the watched repo
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  defaultSessionId: string | null;
}

export interface ApiError {
  error: {
    code: 'BAD_REQUEST' | 'INVALID_SESSION_ID' | 'NOT_FOUND' | 'METHOD_NOT_ALLOWED' | 'FORBIDDEN_HOST' | 'SOURCE_UNAVAILABLE' | 'INTERNAL_ERROR';
    message: string;
    details?: string;
    retryable: boolean;
  };
}
```

**Canonical invariants:**
- `counts.working` = tasks in `['briefing', 'working', 'returning']`.
- `counts.done` = tasks in `['done', 'partial']`.
- `round` starts at `0` and goes up by one each time a finished agent is sent back to work. A message to an agent that is still working joins its current round.
- `escalated = true` only when an agent comes back **blocked** in round 2 or later. A round 2 that is still running is `working`, not `blocked`.
- An agent that failed, was stopped, was interrupted or was declined is `blocked` with the reason in `blockedQuestion`. It is never `done` or `partial`, and `completedAt` stays `null`.
- `label` and `prompt` are `''` when the log holds no text typed by the user. The UI supplies its own wording.
- `TaskNode.agentName` always matches an `AgentSpec.name` in `snapshot.agents` (unknown subagents are synthesized with `tier: 'other'`, `color: 'slate'`).

**What live values mean.** Logs show that an agent started, that it is still writing, and that it finished. They do not show how much work is left, so the live watcher never estimates it.

| Field | Live value |
| --- | --- |
| `progress` | `0` queued, `50` started and not finished (also `blocked` and `partial`), `100` done. `50` means "in progress", not "half done", so the UI should show the last update rather than a percentage. Demo scenarios may use any value. |
| `status` | `working` from launch, `returning` when an Antigravity agent sent a message without a report, then `done`, `partial` or `blocked`. `verifying` is not used by the live parsers: nothing in the logs ties a check to one agent. |
| `elapsedMs` | Time the agent actually ran, summed over its rounds. The waiting time between rounds is left out. Uses the duration the harness reports when there is one. For a running agent it grows only as far as the logs prove activity. |
| `doneWhen[].state` | `pass` when the agent reports `done`, with the evidence "Reported by the agent, not checked by the watcher."; `pending` again when it is sent back. |
| `deliverables` | Paths named in the brief's CREATE / CHANGE section and in the report, at most 20. Sentences are never listed. |
| `jobSize` | From the number of agents: 0 `question`, 1 `small`, 2-3 `medium`, 4 or more `large`. |

**Live phase**, first match wins:

1. A question to the user is open: `clarify`, or `questions` once there are tasks.
2. No tasks: `plan` when the log shows a plan or an answered question, otherwise `orient`. Never `verify`.
3. An agent reported `blocked` and nothing was dispatched since: `questions`.
4. An agent is running: `delegate`.
5. All agents finished and the turn has ended: `close-out`.
6. All agents finished and the turn is still open: `verify`, or `orient` when the user has typed a new request.

## 4. REST & SSE API Contract

Base URL: `http://127.0.0.1:4174` (configurable via `COS_WATCHER_PORT` env, default `4174`; bind host hardcoded to `127.0.0.1` unless explicitly overridden by `COS_WATCHER_HOST=127.0.0.1`).  
Vite proxy (`dashboard/vite.config.ts`): `'/api': { target: 'http://127.0.0.1:<port>', changeOrigin: false, ws: false }`, where `<port>` is the same `COS_WATCHER_PORT` (default `4174`).

| Method & Path | Query Params | Success | Errors | Behavior |
| --- | --- | --- | --- | --- |
| `GET /api/health` | — | `200 HealthResponse` | `403`, `405`, `500` | Liveness + per-source availability (`ok \| empty \| missing`). |
| `GET /api/sessions` | — | `200 SessionsResponse` | `403`, `405`, `500` | Sessions of every project: the watched repo's first, then the others, each group newest activity first. `defaultSessionId` is the first one listed, so it is the watched repo's most recently active session, or the newest of all when the watched repo has none. Returns `{ sessions: [], defaultSessionId: null }` when no logs exist (never 404). |
| `GET /api/snapshot` | `sessionId?` | `200 MissionControlSnapshot` | `400`, `403`, `404`, `405`, `500` | Returns current snapshot. Omitting `sessionId` selects `defaultSessionId` or synthesizes an idle repo-roster snapshot (`tasks: []`, `phase: 'orient'`) if zero sessions exist. |
| `GET /api/events` | `sessionId?`, `sinceSeq?` | `200 text/event-stream` | `400`, `403`, `404`, `405`, `500` | Streams live SSE updates for the target session. Sends initial `event: snapshot` immediately on connect. |

All non-`GET` requests return `405` with `ApiError`. Unknown `/api/*` paths return `404`. `sessionId` must match `/^[a-zA-Z0-9_-]{1,80}$/` and exist in the watcher's in-memory session registry (no raw filesystem paths allowed).

**Every failure has an `ApiError` body**, so a client can treat a 5xx without one as "the watcher is not running". This includes exceptions (`500 INTERNAL_ERROR`, without details), requests that are not valid HTTP (`400 BAD_REQUEST`) and a missing `Host` header (`403 FORBIDDEN_HOST`). `/api/events` builds its first frame before it sends the `200`, so it can still fail properly.

### Example Payloads

`GET /api/health` → `200 OK`:
```json
{ "ok": true, "schemaVersion": "1.0", "pid": 48210, "uptimeMs": 14230, "watchedRepoRedacted": "~/Developer/Chief-of-Staff", "sources": { "manifests": "ok", "antigravity": "ok", "claude": "missing", "git": "ok" }, "sessionCount": 2 }
```

`GET /api/snapshot?sessionId=ag-fca6165a` → `404 Not Found` (`ApiError`):
```json
{ "error": { "code": "NOT_FOUND", "message": "Session 'ag-fca6165a' was not found in the active watcher registry.", "retryable": false } }
```

`GET /api/sessions` → `200 OK`:
```json
{ "sessions": [
  { "id": "ag-fca6165a", "label": "Mission Control Build", "source": "antigravity", "phase": "delegate", "updatedAt": "2026-12-31T03:16:44Z", "taskCount": 4, "blockedCount": 1, "repoName": "Chief-of-Staff", "repoPathRedacted": "~/Developer/Chief-of-Staff", "branch": "main", "isWatchedRepo": true },
  { "id": "cc-1b2c3d4e", "label": "", "source": "claude", "phase": "orient", "updatedAt": "2026-12-31T04:02:10Z", "taskCount": 0, "blockedCount": 0, "repoName": "other-app", "repoPathRedacted": "~/Developer/other-app", "branch": null, "isWatchedRepo": false }
], "defaultSessionId": "ag-fca6165a" }
```

### 4.1 SSE Framing, Heartbeat & Reconnect Backoff
Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.

- **Initial frame:** `id: <rev>\nevent: snapshot\ndata: <JSON MissionControlSnapshot>\n\n`
- **Incremental frame:** `id: <event.seq>\nevent: delta\ndata: <JSON MissionEvent>\n\n`
- **Snapshot reset frame:** `event: snapshot` with incremented `revision`. Sent when something outside a task changes (manifests, git, project, label, prompt, job size, questions and answers, warnings) and, at most every 10 seconds, when a running agent has written to its own log. Deltas only carry task fields and the phase.
- The session list is not streamed. Clients refetch `GET /api/sessions` to update it.
- **Keepalive comment:** `: keepalive <unixMs>\n\n` every **15 seconds**.
- **Idle/client cleanup:** Remove listener immediately on `req.on('close')`; cap concurrent SSE clients at `16` (evict oldest idle stream on overflow).
- **Client reconnect backoff:** On `EventSource` error, close and retry after `min(15000, 1000 * 2^attempt) + random(0..400)ms` (1s → 2s → 4s → 8s → 15s cap). After **2 consecutive failures**, set HUD state to `offline/stale`, keep displaying the last snapshot, and expose one-click switch to Demo Replay. Reset `attempt = 0` on first received `snapshot` or `delta`.
- **Resume:** Pass `Last-Event-ID` or `?sinceSeq=<n>`; if `sinceSeq` is still inside the 100-event ring buffer, replay missed `delta` events, otherwise emit a fresh `snapshot`.

## 5. Live Watcher Parsing Heuristics & Redaction

Watched repo path comes from `COS_WATCHED_REPO` env (default: `path.resolve(serverDir, '../..')`, i.e., repo root).

### 5.1 Specialist Manifests (`parsers/frontmatter.mjs`)

Scan order and override precedence (later wins when `name` matches):
1. `bundled`: `<repo>/agents/*.md`
2. `user`: `~/.claude/agents/*.md`
3. `project` (lower): `<repo>/.agents/agents/*.md`
4. `project` (higher): `<repo>/.claude/agents/*.md`

Rules:
- Skip files starting with `_` (e.g., `_template.md`) and non-`.md` files.
- Keep `chief-of-staff` (`isHub: true`, `sectorIndex: 0`); sort remaining agents by `tier` priority (`project`, `user`, `bundled`, `other`) then alphabetically for deterministic `sectorIndex: 1..N`.
- Parse YAML frontmatter between opening `---` and closing `---` (no external YAML library): extract `name`, `description`, `disallowedTools` (comma-separated → trimmed string array), and `color` (fallback `'slate'` if unrecognized). Skip malformed files and append a warning string.

### 5.2 Reading Logs (`watcher.mjs`, `parsers/antigravity.mjs`, `parsers/claude.mjs`)

**Which files.** Limits are per project, so a busy project cannot push the watched repo out.

| Source | Files followed | Session ID |
| --- | --- | --- |
| Claude Code: `~/.claude/projects/<folder>/*.jsonl` | The watched repo's newest 10. Folders whose name starts with the watched repo's (sub-folders, worktrees): newest 3 each, at most 10. Every other project: newest 3 each, at most 15. | `cc-<hash8>` |
| Antigravity: `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl` | The newest 40, plus up to 10 older ones that mention the watched repo's path in their first 128 KiB. At most 200 older ones are checked, 20 per tick, each once. | `ag-<id.slice(0, 8)>` |

- Agent transcripts are not sessions. Claude's (`<session>/subagents/`, or `agent-*.jsonl` in older versions) are never read; only their modification date is, to know when a running agent was last active. An Antigravity agent's own conversation is left out of the session list when its parent is listed, but can still be opened by ID.
- An agent ID comes from a log, so it must match `/^[a-zA-Z0-9_-]{1,64}$/` before it is used in a file name.
- A missing or unreadable root sets that source to `missing` and is otherwise silent.
- **Incremental tailing:** Track `{ path, offset, partialLine, inode }` per file. Read at most **512 KiB per poll tick** (`fs.open` + `fs.read` from `offset`). If `stat.size < offset` or `stat.ino !== inode` (truncation/rotation), reset `offset = 0`, `partialLine = ''`. Buffer trailing bytes without `\n` in `partialLine` until next tick.
- **Catching up:** While a log has unread bytes and can be read, ticks follow each other without waiting for the poll interval. Until a session is caught up it sends no deltas and carries the warning "Still reading this session's log…". Requests are answered from the first tick on.
- **Malformed lines:** Catch `JSON.parse` errors per line, increment `skippedLines`, emit at most one `warning` event per batch, never crash. Unknown record shapes are ignored.
- **Quiet agents:** A running agent whose logs have been silent for 30 minutes or more stays `working`, and the snapshot carries a warning. The logs cannot tell whether it was lost.

### 5.3 From Log to Session

**Project (`parsers/project.mjs`).** Each session describes its own project. Git runs only in the watched repo.

| | Claude Code | Antigravity |
| --- | --- | --- |
| Project | The folder the session started in: the ancestor of the record's `cwd` that the log folder is named after. Moving elsewhere later does not change it. | Not logged. Uses the folders its commands `cd` to and the files its tools touch: the watched repo when at least half of them are inside it, otherwise the most used `cd` folder, otherwise `repoName: 'Unknown project'` with an empty path. |
| Branch | The last `gitBranch` in the log (`HEAD` counts as detached: `null`). | Not logged. The live branch for the watched repo, otherwise `null`. |

- `isWatchedRepo` is true for the watched repo, its sub-folders and its `.claude/worktrees/*`. A sibling such as `repo-2` is a different project.
- `session.git` is live only for the watched repo's own checkout. For other projects and for worktrees it is `{ branch, statusShort: [], recentCommits: [], available: false }`. `branch` can be set while `available` is `false`.
- A session in the home folder itself is named `~`, because the folder name is the user's name.

**Text (`parsers/text.mjs`).** Labels, prompts and task titles are cleaned, then redacted, then cut:

1. Use only the text inside `<command-args>` when there is one.
2. Drop `<system-reminder>`, `<command-message>` and `<command-name>` blocks with their content. Strip other tags and keep their text.
3. Strip leading quotes, `/chief-of-staff` and `GOAL:`. Collapse white space.
4. When nothing is left, use the next text the user typed. If there is none, send `''`.

A question that is empty or only says "None", "N/A", "No questions" or the like, in any case and with any punctuation or list marker, is not a question. It never blocks a task.

**Reports.** The first status word after `STATUS:` counts. A report with real `QUESTIONS` and no status is `blocked`. An agent that finished without a report is `done` with `reportBack: null`.

**Claude Code records (`parsers/claude.mjs`)**

| Record | Effect |
| --- | --- |
| `tool_use` `Agent` / `Task` | New task, `working`. Title from `description`, agent from `subagent_type`, brief from `prompt`. |
| `tool_result` of that call | Background launch: records the agent ID. Foreground agent: finishes the task with the report in the result. Error, interruption or refusal: `blocked`. |
| `<task-notification>` (queue operation, attachment or user record) | Finishes the current round, with the real duration. `completed` means finished; `failed`, `killed` and the like mean `blocked`. |
| Hand-back message from an agent | Finishes the round with its report. It may come before or after the notification. |
| `SendMessage` and its result | When the result says the agent was resumed: `round + 1`, `working`. When the message was queued for a running agent, failed, or went to another session: nothing changes. |
| `TaskStop` result | The task is `blocked`. |
| `AskUserQuestion` and its result | Questions and answers, matched by question text. |

The harness logs the same notification or report several times. Each counts once per round, and one dated before the current round started is ignored. Records of agents' inner work (`isSidechain`) and repeated API records are ignored.

**Antigravity records (`parsers/antigravity.mjs`).** Every tool argument is JSON text, sometimes cut short by the log. It is decoded first.

| Record | Effect |
| --- | --- |
| `invoke_subagent` | New task, `working`. The agent is `TypeName`, never a name found in the brief. Title from the brief's `GOAL`, otherwise `Role`. |
| Result "Created the following subagent" | Gives the oldest launch without one its conversation ID. Launches that failed become `blocked`. |
| Message from an agent's conversation ID | With a report: finishes the round. Without one: `returning`, then `done` once the agent's own conversation has ended. Messages from background commands (`<id>/task-<n>`) are ignored. |
| `send_message` to an agent | Reopens a finished agent: `round + 1`, `working`. |
| `ask_question` and its result | Questions and answers, matched by number. |
| `define_subagent` | Adds an `AgentSpec` with `tier: 'other'`. |
| `update_steps` | Shows that there is a plan. It says nothing about any one agent. |

### 5.4 Read-Only Git Metadata (`parsers/git.mjs`)

- Run via `child_process.execFile('git', args, { cwd: watchedRepo, timeout: 2500, maxBuffer: 65536, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })` — never `exec` / shell strings.
- Commands: `git rev-parse --abbrev-ref HEAD`, `git status --short`, `git log --oneline -5`.
- Cache result for **5 seconds** (invalidate on `.git/HEAD` or `.git/index` mtime change).
- Never runs in any folder but the watched repo.
- On error/missing git binary/non-repo dir, return `{ branch: null, statusShort: [], recentCommits: [], available: false }` and set `sources.git = 'unavailable'`.

### 5.5 Redaction Rules (`redact.mjs`)

Applied to **every** string field before leaving the server (summaries, prompts, questions, reports, git lines, source paths):
- Replace the home folder with `~` wherever it appears in the text, including `file://` URLs, URL-encoded paths and the dash-encoded folder names of Claude Code (`-Users-alice-…`). Other users' folders are left alone.
- Scrub secrets → `[REDACTED]`. The patterns are in `redact.mjs`:
  - Known tokens: `sk-…`, Stripe, GitHub (`gh?_…`, `github_pat_…`), GitLab, npm, Slack, Google, AWS access keys, JWTs.
  - `Bearer …`, and `key: value` or `key=value` pairs named like a key, token, secret, password or passphrase, also as JSON and with a suffix (`SECRET_ACCESS_KEY=…`).
  - Private key blocks of any type, also when the log cut off the end.
  - Secrets in URL queries, and `user:password@` in URLs.
- Redact **before** cutting or splitting text, so that no half of a secret can get past the patterns.
- Truncate individual strings: `summary ≤ 180` chars, `prompt ≤ 400`, `brief.goal ≤ 300`, `blockedQuestion ≤ 220`, `reportBack.howToVerify ≤ 400`, array entries ≤ 240 chars.

## 6. Colony Layout, Palette & State Mapping

The colony has three views: **3D** (default, `ColonyScene` with `renderStyle="hybrid"`), **Diorama** (`DioramaColonyView`) and **Mesh** (`ColonyScene` with `renderStyle="mesh"`).

### 6.1 Building Placement (`dashboard/src/scene/placement.ts`)

Buildings stand on the ground plane (`y = 0`) with the hub at the origin and `+z` towards the default camera. Each bundled specialist has a fixed place keyed by **name** (Section 6.2), so buildings stay put between Demo and Live. `sectorIndex` does not decide where a building stands.

```ts
export interface GroundPoint { x: number; z: number }
export type ColonyShape = 'wide' | 'tall';

// 'tall' when freeWidth / freeHeight < 0.9, measured inside the area the HUD leaves free
export function getColonyShape(freeWidth: number, freeHeight: number): ColonyShape;

export function getColonyPlacements(
  agents: ReadonlyArray<Pick<AgentSpec, 'name' | 'isHub'>>,
  shape: ColonyShape = 'wide',
): ReadonlyMap<string, GroundPoint>;
```

- **`wide`:** one ring around the hub.
- **`tall`** (portrait screens): three columns at `x = -4.2, 0, 4.2`, staggered so neighbouring labels never share a line.
- **Custom agents** are sorted by name. In `wide` they fill an outer ring of 14 slots at radius `12.4`, starting straight behind the hub and alternating sides towards the front; each further ring adds 6 slots and `4.8` to the radius. In `tall` they add rows of three behind the colony.

`hexMath.ts` now serves only Mesh: `HEX_RADIUS = 2.15` for its hex bases and `sampleArcPoint` for its bot paths. 3D and Diorama use `samplePath` in `botMotion.ts`.

### 6.2 Bundled Specialist Roster & Colors

| Agent Name | Frontmatter Color | Accent Hex | `disallowedTools` | Demo `sectorIndex` | Place `(x, z)`: `wide`; `tall` | Visual Props |
| --- | --- | --- | --- | --- | --- | --- |
| `chief-of-staff` | `purple` | `#A855F7` | `Write, Edit, NotebookEdit` | `0` | `(0, 0)`; same | Central lander pod + dish |
| `ux-designer` | `cyan` | `#06B6D4` | `Bash, NotebookEdit` | `1` | `(-6.5, -2.2)`; `(-4.2, -2)` | Drafting dome + board |
| `design-systems` | `green` | `#22C55E` | `NotebookEdit` | `2` | `(-5.8, 5.3)`; `(-4.2, 8)` | Stacked token crates |
| `systems-architect` | `orange` | `#F97316` | `NotebookEdit` | `3` | `(-3.5, -7.5)`; `(-4.2, -13.6)` | Comms tower + blueprint pod |
| `data-architect` | `yellow` | `#EAB308` | `NotebookEdit` | `4` | `(6.5, -2.2)`; `(4.2, -2)` | Twin silo tanks |
| `frontend-developer` | `blue` | `#3B82F6` | `NotebookEdit` | `5` | `(-2.1, 8.6)`; `(0, 11.4)` | Console bay + screen |
| `swift-macos-engineer` | `red` | `#EF4444` | `NotebookEdit` | `6` | `(5.8, 5.3)`; `(4.2, 8)` | Precision chassis rig |
| `voice-ai-engineer` | `pink` | `#EC4899` | `NotebookEdit` | `7` | `(3.5, -7.5)`; `(4.2, -13.6)` | Acoustic array dish |
| `privacy-engineer` | `green` | `#10B981` | `NotebookEdit` | `8` | `(2.1, 8.6)`; `(0, -18)` | Shielded vault pod |

*(Note: `privacy-engineer` uses emerald `#10B981` to stay visually distinct from `design-systems` `#22C55E` while honoring `color: green`.)* Fallback `slate`: `#94A3B8`. Terrain palette: dusty ochre `#B86B35` / `#8C4B24`, dark basalt hex deck `#1E242E`, ambient sky dusk `#0D1117`.

### 6.3 TaskStatus → Visual & Bot Animation Mapping

| `TaskStatus` | Hex Rim Emissive | White Bot Behavior | Extra Cue |
| --- | --- | --- | --- |
| `queued` | Dim slate (`#475569`, intensity `0.25`) | Parked near lander ring | Dashed faint path |
| `briefing` | Agent accent (`0.9`) | Walks along arc `lander → sector` | Brief tether pulse |
| `working` | Agent accent (`1.3`, subtle breath) | Orbits sector prop at `0.7 rad/s`, slight bob | Small floating work pips |
| `blocked` | Pulsing amber (`#F59E0B`, `1.8` blink `2Hz`) | Stops facing lander, gentle rock | Rising amber beacon pillar (`QUESTIONS`) |
| `verifying` | Cool cyan (`#38BDF8`, `1.2`) | Paces sector perimeter slowly | Rotating scan ring around pod |
| `returning` | Agent accent (`1.0`) | Walks arc `sector → lander` | Carrying glowing report chip |
| `done` | Soft emerald (`#22C55E`, `0.7`) | Docked at sector bay | Solid check ring |
| `partial` | Warm yellow (`#EAB308`, `0.8`) | Docked half-offset at sector | Dashed amber ring |

Live sessions never send `verifying`: nothing in the logs ties a check to one agent. It appears only in the demo.

The rim colours and intensities above apply to Mesh; 3D and Diorama take their status colours from `src/scene/statusLook.ts`.

**Reduced motion:** When `prefers-reduced-motion: reduce` is active, disable camera lerp animations, beacon blinking, orbit rotation, and bobbing; snap bots directly to target positions (lander / midpoint / sector) and convey status through static rim color + icon badge.

### 6.4 Camera Focus & HUD Bindings

- **Overview camera (3D, Mesh):** `fov: 22`, 32° above the horizon, seen from the front. `frameOverview` (`framing.ts`) picks the closest distance that fits every building in the area the HUD leaves free (`viewInsets`). `OrbitControls` allow distances from `15` to `1.35` times the overview's, and 24–42° above the horizon in 3D or 11–78° in Mesh.
- **Overview (Diorama):** fitted to the same free area, with pan and a zoom of `0.65` to `2.2` times that fit.
- **Focus on select:** a new `focusNonce` sends the camera to the selected agent, or back to the overview when nothing is selected. Changing mode, scenario or session, or losing the selected task, also returns to the overview, as does clicking the hub or empty ground. Moves settle in about a second and stop as soon as the user drags or scrolls.
- **Re-framing:** when a panel or the window changes size, the view eases or jumps to fit again, unless the user has moved it.
- **HUD:** layout, components, states, copy and keyboard behaviour (including `Esc`) are in `docs/ux/mission-control.md`, Sections 2–5.

## 7. Demo Replay Scenarios (`dashboard/src/demo/scenarios.ts`)

Playback clock supports `Play / Pause`, `1x / 2x / 4x`, `Restart`, and step scrubber over deterministic event frames (`t = 0..N`). Both scenarios satisfy `MissionControlSnapshot` identically to live responses.

### Scenario 1: README Onboarding Flow (`demo-onboarding`)
Grounded in `README.md` lines 37–97 (`jobSize: 'medium'`, `totalAgentRuns: 2`, `activeAgentCount: 1`):
- **Prompt:** `/chief-of-staff Design and specify the onboarding flow for first-time teams, including empty/loading/error states and the design-system tokens it needs`
- **Frames:**
  1. `orient` — Roster loaded, `git.available: true` (`main`).
  2. `clarify` — 2 clarifying questions (`Who starts onboarding?`, `Are invites required?`) + operator answers (`Team owner creates workspace`, `Invitations optional; skip to dashboard`).
  3. `plan` — Ledger populated: `t1` (`ux-designer`, `docs/ux/onboarding.md`, dependsOn `[]`), `t2` (`design-systems`, `docs/design-system/specs/onboarding.md`, dependsOn `['t1']`).
  4. `delegate` — `ux-designer` bot walks lander → sector 1 (`briefing` → `working`).
  5. `verify` — `ux-designer` returns with `REPORT BACK (STATUS: done)`, all 3 `DONE WHEN` checks flip `pass`.
  6. `delegate` — `design-systems` bot walks lander → sector 2 (`briefing` → `working`).
  7. `verify` — `design-systems` returns with `REPORT BACK (STATUS: done)`, all 3 `DONE WHEN` checks flip `pass`.
  8. `close-out` — Both tasks `done`, summary ready.

### Scenario 2: Full Multi-Agent Build with Blocker & Send-Back (`demo-full-build`)
Showcases parallel fan-out (cap of 3 concurrent bots), `QUESTIONS` blocker beacon, and a `send_back` round (`jobSize: 'large'`, `totalAgentRuns: 5`, `activeAgentCount: 3`):
- **Tasks:** `t1` (`systems-architect` → `docs/architecture/api.md`), `t2` (`data-architect` → `docs/data/schema.md`), `t3` (`ux-designer` → `docs/ux/dashboard.md`), `t4` (`frontend-developer` → `src/App.tsx`, dependsOn `['t1','t3']`), `t5` (`privacy-engineer` → `docs/privacy/audit.md`, dependsOn `['t1','t2']`).
- **Key beat A (`questions`):** While `t1`/`t2`/`t3` run in parallel, `t2` raises a `QUESTIONS` block (`"Retain deleted transcripts for 7d or purge immediately?"`) → pulsing amber beacon pillar at sector 4. Operator answer resumes `t2`.
- **Key beat B (`verify` + `send_back`):** `t4` reports `done`, but one `DONE WHEN` check fails (`"Missing reduced-motion fallback"`). Chief of Staff sends back to the **same `agentId`** with `round: 1`. `t4` re-enters `working`, fixes it, returns `done`, check flips `pass`, then `t5` completes → `close-out`. *(Include a second branch/replay frame or badge tooltip demonstrating `round: 2` escalation rule.)*

## 8. Resilience States & Security Boundary

### 8.1 UI State Matrix

HUD behaviour and copy for each state are in `docs/ux/mission-control.md` (Section 3, and the `C` numbers in Section 4). This table adds the triggers and what the colony does.

| State | Trigger | Behavior |
| --- | --- | --- |
| **Loading** | Live is waiting for a session's first `/api/snapshot`. | HUD: placeholder rows, plus C41 after 5 seconds. Colony: the agent roster with no tasks, never demo data. |
| **Empty (no tasks)** | The snapshot has no tasks. | HUD: C43 in Live, C44 in the demo. Colony: the full roster, without bots. |
| **Empty (no sessions)** | `/api/sessions` is empty, or `sources.antigravity` and `sources.claude` are both `missing`. | HUD: C42. Colony: as above. |
| **Offline** | No answer: network error, timeout, or a `5xx` without an `ApiError` body. | HUD: C10 before any data, C11 after. The last snapshot stays, and the client keeps reconnecting (Section 4.1). |
| **Error** | The watcher answers with an `ApiError` or unreadable data. | HUD: C12–C14; the raw server message is never shown. |
| **3D failure** | The canvas throws, or the WebGL context is lost. | A card with a retry button takes the colony's place; the HUD keeps working (`CanvasErrorBoundary.tsx`). |
| **Reduced Motion** | `prefers-reduced-motion: reduce` | Static hex rims, instant bot snaps, no camera lerp, no beacon blink. |

### 8.2 Security & Safety Boundary

- **Loopback only:** Watcher binds exclusively to `127.0.0.1:4174` and rejects requests whose `Host` header is not `127.0.0.1`, `localhost`, or `[::1]` (any port) with `403 FORBIDDEN_HOST` (prevents DNS rebinding).
- **No CORS wildcard:** Omit `Access-Control-Allow-Origin: *` (Vite proxy makes requests same-origin).
- **Strictly read-only:** `GET` only; zero write/edit/delete/exec endpoints; `git` uses `execFile` + `GIT_OPTIONAL_LOCKS=0`.
- **No path traversal:** Clients never pass file paths—only allowlisted `sessionId` slugs resolved from server memory.
- **No secret leakage:** All emitted strings pass through `redact.mjs` before serialization; logs/transcripts never leave localhost.
- **Bounded resource usage:** Max `512 KiB` per poll tick per JSONL file, max `100` buffered `recentEvents`, max `16` concurrent SSE clients, max `50` `git status` lines, `2.5s` git subprocess timeout.
