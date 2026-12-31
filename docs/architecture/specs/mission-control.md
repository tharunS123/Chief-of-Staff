# Chief of Staff Mission Control — Technical Architecture Spec

**Status:** Implementation-ready contract v1.0  
**Scope:** Self-contained `dashboard/` app (no changes to existing root repo files).  
**Primary owners:** `frontend-developer` (`dashboard/src/**`), `watcher-engineer` (`dashboard/server/**`).

## 1. System Overview & Runtime Baseline

Mission Control visualizes Chief of Staff orchestration as an interactive 3D hexagonal colony inspired by Bot Crossing: a central lander for `chief-of-staff`, surrounding specialist hex sectors, animated worker bots moving along brief/report paths, a floating task popover, and a translucent right-hand control sidebar.

- **Two data modes behind one snapshot shape:**
  1. **Demo Replay (default on first load or when watcher is offline):** Zero-dependency deterministic client playback of two curated Chief of Staff scenarios.
  2. **Live Watcher:** Read-only local Node ESM server (`127.0.0.1:4174`) scanning specialist manifests, Antigravity transcripts, optional Claude Code logs, and read-only `git` metadata.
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
    Scene["scene/\nHex Colony + Bots + Camera"]
    HUD["hud/\nPopover + Right Sidebar"]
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
    UI->>UI: Fall back cleanly to Demo Replay + show offline badge
  end
```

## 2. Module Boundaries & File Ownership Matrix

| Path | Owner | Responsibility | Must NOT touch |
| --- | --- | --- | --- |
| `docs/architecture/specs/mission-control.md` | `systems-architect` | Canonical contract shared by both engineers. | — |
| `dashboard/package.json`, `dashboard/vite.config.ts`, `dashboard/tsconfig*.json`, `dashboard/index.html`, `dashboard/tailwind.config.*` | `frontend-developer` | Build tooling, `/api` proxy to `127.0.0.1:4174`, npm scripts (`dev`, `build`, `test`, `test:server`). | `dashboard/server/**`, root repo files |
| `dashboard/src/types/mission.ts` | `frontend-developer` | Exact TypeScript interfaces from Section 3. | — |
| `dashboard/src/demo/**` | `frontend-developer` | Scenario 1 & Scenario 2 fixtures + playback clock/scrubber. | `dashboard/server/**` |
| `dashboard/src/scene/**` | `frontend-developer` | Hex math, planet surface, lander, specialist pods, bots, beams, camera rig. | `dashboard/server/**` |
| `dashboard/src/hud/**` | `frontend-developer` | Floating popover card, right sidebar counters/mode/selector/phase strip/ledger, status banners. | `dashboard/server/**` |
| `dashboard/src/lib/api.ts`, `dashboard/src/lib/useMissionStore.ts` | `frontend-developer` | REST fetch with timeout, SSE reconnect backoff, snapshot/delta reducer. | `dashboard/server/**` |
| `dashboard/server/server.mjs` | `watcher-engineer` | HTTP server on `127.0.0.1:4174`, route dispatch, host check, SSE hub + heartbeat. | `dashboard/src/**`, `dashboard/package.json` |
| `dashboard/server/watcher.mjs` | `watcher-engineer` | Directory scanning, `fs.watch` + polling fallback, byte-offset JSONL tailing, rev counter. | `dashboard/src/**` |
| `dashboard/server/parsers/*.mjs` | `watcher-engineer` | `frontmatter.mjs`, `antigravity.mjs`, `claude.mjs`, `git.mjs`, `builder.mjs`. | `dashboard/src/**` |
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
  sectorIndex: number; // 0 = hub, 1..n = deterministic outer ring slot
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
  repoName: string;
  repoPathRedacted: string; // '~/Developer/Chief-of-Staff' etc.
  prompt: string;
  jobSize: JobSize;
  phase: WorkflowPhase;
  startedAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
  clarifyingQuestions: string[];
  clarifyingAnswers: string[];
  activeAgentCount: number; // max concurrent specialists (CoS caps at 3)
  totalAgentRuns: number; // CoS asks user before > 6
  git: GitSummary;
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
- `round` starts at `0`, increments on each `send_back`. When `round >= 2` and a check still fails, `escalated = true` and `status = 'blocked'`.
- `TaskNode.agentName` always matches an `AgentSpec.name` in `snapshot.agents` (unknown subagents are synthesized with `tier: 'other'`, `color: 'slate'`).

## 4. REST & SSE API Contract

Base URL: `http://127.0.0.1:4174` (configurable via `COS_WATCHER_PORT` env, default `4174`; bind host hardcoded to `127.0.0.1` unless explicitly overridden by `COS_WATCHER_HOST=127.0.0.1`).  
Vite proxy (`dashboard/vite.config.ts`): `'/api': { target: 'http://127.0.0.1:4174', changeOrigin: false, ws: false }`.

| Method & Path | Query Params | Success | Errors | Behavior |
| --- | --- | --- | --- | --- |
| `GET /api/health` | — | `200 HealthResponse` | `403`, `405` | Liveness + per-source availability (`ok \| empty \| missing`). |
| `GET /api/sessions` | — | `200 SessionsResponse` | `403`, `405`, `500` | Discovered live sessions sorted newest `updatedAt` first. Returns `{ sessions: [], defaultSessionId: null }` when no logs exist (never 404). |
| `GET /api/snapshot` | `sessionId?` | `200 MissionControlSnapshot` | `400`, `403`, `404`, `405`, `500` | Returns current snapshot. Omitting `sessionId` selects `defaultSessionId` or synthesizes an idle repo-roster snapshot (`tasks: []`, `phase: 'orient'`) if zero sessions exist. |
| `GET /api/events` | `sessionId?`, `sinceSeq?` | `200 text/event-stream` | `400`, `403`, `404`, `405` | Streams live SSE updates for the target session. Sends initial `event: snapshot` immediately on connect. |

All non-`GET` requests return `405` with `ApiError`. Unknown `/api/*` paths return `404`. `sessionId` must match `/^[a-zA-Z0-9_-]{1,80}$/` and exist in the watcher's in-memory session registry (no raw filesystem paths allowed).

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
{ "sessions": [{ "id": "ag-fca6165a", "label": "Mission Control Build", "source": "antigravity", "phase": "delegate", "updatedAt": "2026-12-31T03:16:44Z", "taskCount": 4, "blockedCount": 1 }], "defaultSessionId": "ag-fca6165a" }
```

### 4.1 SSE Framing, Heartbeat & Reconnect Backoff
Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.

- **Initial frame:** `id: <rev>\nevent: snapshot\ndata: <JSON MissionControlSnapshot>\n\n`
- **Incremental frame:** `id: <event.seq>\nevent: delta\ndata: <JSON MissionEvent>\n\n`
- **Snapshot reset frame** (e.g., manifest reload or git update): `event: snapshot` with incremented `revision`.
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

### 5.2 Antigravity Transcripts (`parsers/antigravity.mjs`)

Root: `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`.
- Discover newest 10 conversation directories sorted by `mtimeMs`. Session ID = `ag-<id.slice(0, 8)>` (validated slug).
- **Incremental tailing:** Track `{ path, offset, partialLine, inode }` per file. Read at most **512 KiB per poll tick** (`fs.open` + `fs.read` from `offset`). If `stat.size < offset` or `stat.ino !== inode` (truncation/rotation), reset `offset = 0`, `partialLine = ''`. Buffer trailing bytes without `\n` in `partialLine` until next tick.
- **Malformed lines:** Catch `JSON.parse` errors per line, increment `skippedLines`, emit at most one `warning` event per batch, never crash.
- **Tool call → domain mapping (best-effort; accept both `name`/`tool` and `args`/`input` shapes):**

| Tool Call | Derived State / Event |
| --- | --- |
| `update_steps` | Advances task checklist / `progress`, sets `phase` to `plan` or `verify`. |
| `define_subagent` | Ensures `AgentSpec` exists (`tier: 'other'` if not in manifests). |
| `invoke_subagent` | Creates/updates `TaskNode` (`status: 'briefing'` → `'working'`), extracts `GOAL`/`CREATE`/`DONE WHEN` from prompt, bumps `totalAgentRuns`, records `agentId` from result. |
| `send_message` | If addressed to parent with `QUESTIONS:` → `status: 'blocked'`, `phase: 'questions'`, emit `question_raised`. If containing `REPORT BACK` → parse `STATUS`/`CREATED / CHANGED`/`HOW TO VERIFY`/`ASSUMPTIONS`/`QUESTIONS`/`PROPOSED DELETIONS` into `ReportBack`, set `returning` → `verifying` or `done`. If parent sends corrective feedback → increment `round`, emit `send_back` (if `round >= 2`, set `escalated: true`). |
| `ask_question` | Sets session `phase: 'clarify'` (or `'questions'` when active tasks exist); appends question text to `clarifyingQuestions`. |
| `run_command` / `read_file` | Marks active task `verifying` (when test/lint/build command runs) or updates `updatedAt` heartbeat on matching task. |

### 5.3 Optional Claude Code Logs (`parsers/claude.mjs`)

Root: `~/.claude/projects/` (scan `**/*.jsonl`, depth ≤ 2, newest 5 files).
- If `~/.claude` or `projects/` is missing or unreadable (`ENOENT`/`EACCES`), set `sources.claude = 'missing'` and continue silently.
- Best-effort parse for `user`/`assistant` message lines containing `tool_use` blocks named `Task`/`Agent`, `SendMessage`, or `AskUserQuestion`, mapping to the same `TaskNode` / `ReportBack` / `clarifyingQuestions` structures with session ID `cc-<hash8>`. Unknown record shapes are ignored without warning noise.

### 5.4 Read-Only Git Metadata (`parsers/git.mjs`)

- Run via `child_process.execFile('git', args, { cwd: watchedRepo, timeout: 2500, maxBuffer: 65536, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })` — never `exec` / shell strings.
- Commands: `git rev-parse --abbrev-ref HEAD`, `git status --short`, `git log --oneline -5`.
- Cache result for **5 seconds** (invalidate on `.git/HEAD` or `.git/index` mtime change).
- On error/missing git binary/non-repo dir, return `{ branch: null, statusShort: [], recentCommits: [], available: false }` and set `sources.git = 'unavailable'`.

### 5.5 Redaction Rules (`redact.mjs`)

Applied to **every** string field before leaving the server (summaries, prompts, questions, reports, git lines, source paths):
- Replace `os.homedir()` prefix with `~` (e.g., `/Users/alice/...` → `~/...`).
- Scrub secrets → `[REDACTED]`:
  - `/(sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|xox[baprs]-[a-zA-Z0-9-]{16,}|AIza[0-9A-Za-z_-]{30,})/g`
  - `/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi`
  - `/(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?[^\s"',}]{8,}["']?/gi`
  - `/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g`
  - URL query secrets: `/([?&](?:token|key|api_key|secret|sig)=)[^&\s]+/gi` → `$1[REDACTED]`
- Truncate individual strings: `summary ≤ 180` chars, `prompt ≤ 400`, `brief.goal ≤ 300`, `blockedQuestion ≤ 220`, `reportBack.howToVerify ≤ 400`, array entries ≤ 240 chars.

## 6. 3D Hex Colony Layout, Palette & State Mapping

### 6.1 Pointy-Top Axial Hex Math (`dashboard/src/scene/hexMath.ts`)

Use flat modular hex platforms on the dusty orange-ochre terrain plane (`y = 0`), hex radius `R = 2.15`, gap spacing multiplier `S = 1.08`:

```ts
export const HEX_RADIUS = 2.15;
export const HEX_SPACING = 1.08;

export function axialToWorld(q: number, r: number): [number, number, number] {
  const size = HEX_RADIUS * HEX_SPACING;
  const x = size * Math.sqrt(3) * (q + r / 2);
  const z = size * (3 / 2) * r;
  return [x, 0, z];
}

// Ring 0: hub (chief-of-staff)
// Ring 1 (indices 1..6): 6 primary adjacent sectors
// Ring 2 (indices 7..18): outer ring (covers remaining bundled + custom project/user agents)
export const SECTOR_RING_COORDS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], // 0: chief-of-staff (central lander)
  [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], // Ring 1
  [2, 0], [1, 1], [0, 2], [-1, 2], [-2, 2], [-2, 1],  // Ring 2
  [-2, 0], [-1, -1], [0, -2], [1, -2], [2, -2], [2, -1],
];
```

For `sectorIndex >= SECTOR_RING_COORDS.length`, generate Ring 3 deterministically via spiral axial walk.

### 6.2 Bundled Specialist Roster & Colors

| Agent Name | Frontmatter Color | Accent Hex | `disallowedTools` | Default Sector | Visual Props |
| --- | --- | --- | --- | --- | --- |
| `chief-of-staff` | `purple` | `#A855F7` | `Write, Edit, NotebookEdit` | `0 (0,0)` | Central lander pod + dish |
| `ux-designer` | `cyan` | `#06B6D4` | `Bash, NotebookEdit` | `1 (1,0)` | Drafting dome + board |
| `design-systems` | `green` | `#22C55E` | `NotebookEdit` | `2 (0,1)` | Stacked token crates |
| `systems-architect` | `orange` | `#F97316` | `NotebookEdit` | `3 (-1,1)` | Comms tower + blueprint pod |
| `data-architect` | `yellow` | `#EAB308` | `NotebookEdit` | `4 (-1,0)` | Twin silo tanks |
| `frontend-developer` | `blue` | `#3B82F6` | `NotebookEdit` | `5 (0,-1)` | Console bay + screen |
| `swift-macos-engineer` | `red` | `#EF4444` | `NotebookEdit` | `6 (1,-1)` | Precision chassis rig |
| `voice-ai-engineer` | `pink` | `#EC4899` | `NotebookEdit` | `7 (2,0)` | Acoustic array dish |
| `privacy-engineer` | `green` | `#10B981` | `NotebookEdit` | `8 (1,1)` | Shielded vault pod |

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

**Reduced motion:** When `prefers-reduced-motion: reduce` is active, disable camera lerp animations, beacon blinking, orbit rotation, and bobbing; snap bots directly to target positions (lander / midpoint / sector) and convey status through static rim color + icon badge.

### 6.4 Camera Focus & HUD Bindings

- **Overview camera:** `fov: 42`, default position `[0, 13.5, 16.5]`, target `[0, 0.2, 0]`, `OrbitControls` `minDistance: 6`, `maxDistance: 34`, `maxPolarAngle: Math.PI * 0.44`.
- **Focus on select:** Clicking a sector, bot, or sidebar ledger row smoothly lerps camera target toward `[sx, 0.6, sz]` at offset `[+3.8, 4.8, +5.4]` over `550ms` ease-out. Immediately cancel lerp if user starts dragging/zooming (`onStart` on `OrbitControls`). `Esc` or clicking terrain resets to overview.
- **Floating popover card** (anchored to selected `TaskNode` via `@react-three/drei` `<Html>` or clamped screen-space overlay): Agent icon/color dot, task title, `status` pill + `elapsedMs` ticker, `progress` bar, `round` badge if `> 0`, `Open` (expands brief/`DONE WHEN`/`REPORT BACK` drawer) and `Focus` / `Archive` buttons.
- **Right translucent sidebar** (`320–360px` wide, `backdrop-blur-md`):
  - Top 4 counters bound to `snapshot.counts` (`working`, `blocked`, `verifying`, `done`).
  - Mode switch (`Demo Replay` | `Live Watcher`).
  - Session selector (`SessionsResponse.sessions` when `live`; scenario picker when `demo`) + redacted `repoName` / `git.branch` chip.
  - 7-phase pipeline strip highlighting `session.phase` (`orient → clarify → plan → delegate → questions → verify → close-out`).
  - `THREADS / LEDGER` scrollable list of non-archived `tasks` showing `agentName`, `deliverables.length`, `status`, `round`, and `escalated` flag. Clicking selects & focuses in 3D.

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

| State | Trigger | Behavior |
| --- | --- | --- |
| **Loading** | Initial fetch of `/api/health` or `/api/snapshot` (≤ 1.5s) | Show 3D planet + hex grid shell immediately with subtle pulsing hub ring; skeleton rows in sidebar; no blocking blank screen. |
| **Empty (no tasks)** | Live watcher healthy, `session.tasks.length === 0` | Render full colony roster with bots parked at lander; sidebar shows phase `orient` and hint to start `/chief-of-staff` or switch to Demo Replay. |
| **Empty (no logs)** | `sources.antigravity === 'missing'` and `sources.claude === 'missing'` | Same idle roster view + non-alarming source chip noting logs not found; one-click button to Demo Replay. |
| **Offline / Stale** | Watcher unreachable or SSE dropped after 2 retries | Keep last valid snapshot visible with amber `Offline / Stale` pill + retry timestamp; offer instant fallback to Demo Replay. |
| **Error** | HTTP `4xx`/`5xx` or malformed payload | Inline dismissible error banner displaying `ApiError.error.message` and `Retry` button; never crash React tree (wrap Canvas + HUD in an ErrorBoundary + WebGL context-lost fallback card). |
| **Reduced Motion** | `prefers-reduced-motion: reduce` | Static hex rims, instant bot snaps, no camera lerp, no beacon blink. |

### 8.2 Security & Safety Boundary

- **Loopback only:** Watcher binds exclusively to `127.0.0.1:4174` and rejects requests whose `Host` header is not `127.0.0.1`, `localhost`, or `[::1]` (any port) with `403 FORBIDDEN_HOST` (prevents DNS rebinding).
- **No CORS wildcard:** Omit `Access-Control-Allow-Origin: *` (Vite proxy makes requests same-origin).
- **Strictly read-only:** `GET` only; zero write/edit/delete/exec endpoints; `git` uses `execFile` + `GIT_OPTIONAL_LOCKS=0`.
- **No path traversal:** Clients never pass file paths—only allowlisted `sessionId` slugs resolved from server memory.
- **No secret leakage:** All emitted strings pass through `redact.mjs` before serialization; logs/transcripts never leave localhost.
- **Bounded resource usage:** Max `512 KiB` per poll tick per JSONL file, max `100` buffered `recentEvents`, max `16` concurrent SSE clients, max `50` `git status` lines, `2.5s` git subprocess timeout.
