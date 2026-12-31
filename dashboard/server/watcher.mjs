import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LIMITS,
  redactEvent,
  redactHealth,
  redactPath,
  redactSessionSummary,
  redactText,
} from './redact.mjs';
import {
  applyAntigravityRecord,
  createTailState,
  discoverAntigravityTranscripts,
  readJsonlIncremental,
  syncWithAgentLogs,
} from './parsers/antigravity.mjs';
import {
  buildIdleSnapshot,
  buildSnapshot,
  createEventRingBuffer,
} from './parsers/builder.mjs';
import { applyClaudeRecord, discoverClaudeLogs, readClaudeAgentActivity } from './parsers/claude.mjs';
import { loadAgentManifests } from './parsers/frontmatter.mjs';
import { createGitReader, unavailableGitSummary } from './parsers/git.mjs';
import { createSessionDraft, lastActivityMs, makeEvent } from './parsers/ledger.mjs';
import { describeProject } from './parsers/project.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEBOUNCE_MS = 120;
const MANIFEST_RELOAD_INTERVAL_MS = 10000;
const ACTIVITY_PUSH_INTERVAL_MS = 10000;

export const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function resolveWatchedRepo(watchedRepo) {
  return path.resolve(watchedRepo || process.env.COS_WATCHED_REPO || path.resolve(__dirname, '../..'));
}

/** The watched repo as configured and, when a symlink is involved, as the logs will spell it. */
function resolveWatchedRoots(watchedRepo) {
  try {
    return Array.from(new Set([watchedRepo, fs.realpathSync(watchedRepo)]));
  } catch {
    return [watchedRepo];
  }
}

/**
 * Creates the strictly read-only Live Watcher coordinator.
 */
export function createMissionWatcher(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const watchedRepo = resolveWatchedRepo(options.watchedRepo);
  const watchedRoots = resolveWatchedRoots(watchedRepo);
  const antigravityRoot = options.antigravityRoot || path.join(homeDir, '.gemini', 'antigravity', 'brain');
  const claudeRoot = options.claudeRoot || path.join(homeDir, '.claude', 'projects');
  const pollIntervalMs = typeof options.pollIntervalMs === 'number' ? options.pollIntervalMs : DEFAULT_POLL_INTERVAL_MS;
  const startTimeMs = Date.now();

  const gitReader = createGitReader({
    watchedRepo,
    homeDir,
    cacheTtlMs: options.gitCacheTtlMs,
  });

  let closed = false;
  let tickInFlight = null;
  let tickQueued = false;
  let manifestsDirty = true;
  let lastManifestLoadAt = 0;
  let pollTimer = null;
  let debounceTimer = null;

  const fsWatchers = new Map(); // dirPath -> FSWatcher
  const listeners = new Set(); // { sessionId: string | null, callback: Function }
  const peekCache = new Map(); // transcript path -> mentions the watched repo

  let manifestAgents = [];
  let manifestWarnings = [];
  let manifestFingerprint = '';
  let manifestWatchedDirs = [];
  let gitSummary = unavailableGitSummary();
  let idleRevision = 1;

  const sources = {
    manifests: 'missing',
    antigravity: 'missing',
    claude: 'missing',
    git: 'unavailable',
  };

  /**
   * sessionId -> {
   *   source: 'antigravity' | 'claude',
   *   filePath: string,
   *   tail: TailState,
   *   draft: SessionDraft,
   *   ring: EventRingBuffer,
   *   revision: number,
   *   mtimeMs: number,
   *   conversationId: string | null, // Antigravity only
   *   sentActivityMs: number,        // newest agent activity already sent to clients
   *   sentAt: number,                // when that was sent
   *   unsent: boolean,               // changed while catching up, not sent yet
   * }
   */
  const sessions = new Map();

  function newDraft(fileInfo, source) {
    return createSessionDraft({
      id: fileInfo.id,
      source,
      filePath: fileInfo.filePath,
      mtimeMs: fileInfo.mtimeMs,
      project: { folder: fileInfo.folder ?? null },
    });
  }

  function hasListener(sessionId) {
    for (const listener of listeners) {
      if (listener.sessionId === null || listener.sessionId === sessionId) return true;
    }
    return false;
  }

  function notify(sessionId, payload) {
    if (closed) return;
    for (const listener of listeners) {
      if (listener.sessionId === null || listener.sessionId === sessionId) {
        try {
          listener.callback(payload);
        } catch {
          // Listener errors must never crash watcher.
        }
      }
    }
  }

  function watchDir(dirPath, onChange) {
    if (closed || !dirPath || fsWatchers.has(dirPath)) return;
    try {
      if (!fs.existsSync(dirPath)) return;
      const w = fs.watch(dirPath, { persistent: false }, () => {
        if (!closed) onChange();
      });
      w.on('error', () => {
        try {
          w.close();
        } catch {
          // Ignore close error.
        }
        fsWatchers.delete(dirPath);
      });
      fsWatchers.set(dirPath, w);
    } catch {
      // ENOENT / EACCES / EMFILE: fall back to polling gracefully.
    }
  }

  function scheduleDebouncedTick(markManifestsDirty = false) {
    if (closed) return;
    if (markManifestsDirty) manifestsDirty = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!closed) {
        void tick();
      }
    }, DEBOUNCE_MS);
  }

  function syncWatchers() {
    for (const dir of manifestWatchedDirs) {
      watchDir(dir, () => scheduleDebouncedTick(true));
    }
    watchDir(antigravityRoot, () => scheduleDebouncedTick(false));
    watchDir(claudeRoot, () => scheduleDebouncedTick(false));
    watchDir(path.join(watchedRepo, '.git'), () => scheduleDebouncedTick(false));

    for (const entry of sessions.values()) {
      watchDir(path.dirname(entry.filePath), () => scheduleDebouncedTick(false));
    }
  }

  function createSessionEntry(fileInfo, source) {
    return {
      source,
      filePath: fileInfo.filePath,
      conversationId: fileInfo.dirName ?? null,
      sentActivityMs: 0,
      sentAt: 0,
      unsent: false,
      tail: createTailState(fileInfo.filePath),
      draft: newDraft(fileInfo, source),
      ring: createEventRingBuffer(100),
      revision: 1,
      mtimeMs: fileInfo.mtimeMs,
    };
  }

  /** Session fields that a delta event can't carry. */
  function sessionHeader(draft) {
    const { repoName, repoPathRedacted, branch } = describeProject({ draft, watchedRoots, gitSummary, homeDir });
    const answered = draft.clarifyingAnswers.filter(Boolean).length;
    return JSON.stringify([draft.label, repoName, repoPathRedacted, branch, draft.clarifyingQuestions.length, answered, draft.tasks.length]);
  }

  function storeEvents(entry, rawEvents) {
    return rawEvents.map((event) => redactEvent(entry.ring.push(event, entry.draft.id), { homeDir }));
  }

  /** Works out how recently each running agent did something, and settles free-text returns. */
  async function refreshRunningAgents(entry) {
    const { draft } = entry;
    let events = [];
    let latestMs = 0;
    if (entry.source === 'claude') {
      for (const [task, mtimeMs] of await readClaudeAgentActivity(entry.filePath, draft)) {
        task.run.activityMs = Math.max(task.run.activityMs, mtimeMs);
        latestMs = Math.max(latestMs, mtimeMs);
      }
    } else {
      ({ events, latestMs } = syncWithAgentLogs(draft, findConversation, { homeDir }));
    }

    const res = { entry, changed: events.length > 0, needsSnapshot: false, emitted: storeEvents(entry, events) };
    if (latestMs > entry.sentActivityMs && Date.now() - entry.sentAt >= ACTIVITY_PUSH_INTERVAL_MS) {
      entry.sentActivityMs = latestMs;
      entry.sentAt = Date.now();
      res.changed = true;
      res.needsSnapshot = true;
    }
    if (res.changed) entry.revision += 1;
    return res;
  }

  function findConversation(conversationId) {
    if (!conversationId) return null;
    for (const entry of sessions.values()) {
      if (entry.conversationId === conversationId) return entry.draft;
    }
    return null;
  }

  async function processSessionFile(fileInfo, source) {
    let entry = sessions.get(fileInfo.id);
    let isNew = false;

    if (!entry || entry.filePath !== fileInfo.filePath) {
      entry = createSessionEntry(fileInfo, source);
      sessions.set(fileInfo.id, entry);
      isNew = true;
    }

    entry.mtimeMs = Math.max(entry.mtimeMs, fileInfo.mtimeMs || 0);

    const readResult = await readJsonlIncremental(entry.tail);
    if (!readResult.ok) {
      return { entry, changed: isNew, needsSnapshot: isNew, emitted: [] };
    }

    let needsSnapshot = isNew;
    if (readResult.reset) {
      entry.draft = newDraft(fileInfo, source);
      entry.ring.clear();
      needsSnapshot = true;
    }
    const headerBefore = sessionHeader(entry.draft);

    const applyRecord = source === 'claude' ? applyClaudeRecord : applyAntigravityRecord;
    const rawEvents = [];
    for (const record of readResult.records) {
      rawEvents.push(...applyRecord(entry.draft, record, { homeDir }));
    }

    if (readResult.skippedLines > 0) {
      const msg = redactText(
        `Skipped ${readResult.skippedLines} malformed JSONL line(s) in ${entry.draft.id}.`,
        LIMITS.summary,
        { homeDir },
      );
      entry.draft.warnings.push(msg);
      if (entry.draft.warnings.length > 20) {
        entry.draft.warnings.splice(0, entry.draft.warnings.length - 20);
      }
      rawEvents.push({
        ...makeEvent('warning', msg, new Date().toISOString(), { payload: { skippedLines: readResult.skippedLines }, homeDir }),
        phase: entry.draft.phase,
      });
    }

    const emitted = storeEvents(entry, rawEvents);
    // Deltas only carry task fields, so anything about the session itself needs a full snapshot.
    if (sessionHeader(entry.draft) !== headerBefore) needsSnapshot = true;

    const changed = needsSnapshot || readResult.bytesRead > 0 || emitted.length > 0;
    if (changed) {
      entry.revision += 1;
    }

    return { entry, changed, needsSnapshot, emitted, bytesRead: readResult.bytesRead };
  }

  function buildSessionSnapshot(entry) {
    return buildSnapshot({
      draft: entry.draft,
      manifestAgents,
      gitSummary,
      watchedRepo,
      watchedRoots,
      homeDir,
      revision: entry.revision,
      recentEvents: entry.ring.getAll(),
      warnings: entry.tail.remaining > 0
        ? ['Still reading this session\'s log. Older activity is shown until that finishes.', ...manifestWarnings]
        : manifestWarnings,
    });
  }

  function buildFallbackIdleSnapshot() {
    return buildIdleSnapshot({
      manifestAgents,
      gitSummary,
      watchedRepo,
      watchedRoots,
      homeDir,
      revision: idleRevision,
      warnings: manifestWarnings,
    });
  }

  async function runTick() {
    if (closed) return;

    const now = Date.now();
    let globalReset = false;

    if (manifestsDirty || now - lastManifestLoadAt >= MANIFEST_RELOAD_INTERVAL_MS) {
      manifestsDirty = false;
      lastManifestLoadAt = now;
      const manifests = await loadAgentManifests({ watchedRepo, homeDir });
      if (closed) return;
      const nextFp = JSON.stringify({ agents: manifests.agents, warnings: manifests.warnings, status: manifests.status });
      if (nextFp !== manifestFingerprint) {
        manifestFingerprint = nextFp;
        manifestAgents = manifests.agents;
        manifestWarnings = manifests.warnings;
        manifestWatchedDirs = manifests.watchedDirs;
        sources.manifests = manifests.status;
        globalReset = true;
      }
    }

    const gitRes = await gitReader.read();
    if (closed) return;
    gitSummary = gitRes.summary;
    sources.git = gitSummary.available ? 'ok' : 'unavailable';
    if (gitRes.changed) {
      globalReset = true;
    }

    const [agDisc, ccDisc] = await Promise.all([
      discoverAntigravityTranscripts({ homeDir, antigravityRoot, watchedRoots, peekCache }),
      discoverClaudeLogs({ homeDir, claudeRoot, watchedRoots }),
    ]);
    if (closed) return;

    sources.antigravity = agDisc.status;
    sources.claude = ccDisc.status;

    const activeIds = new Set();
    const results = [];

    for (const [source, files] of [['antigravity', agDisc.files], ['claude', ccDisc.files]]) {
      for (const fileInfo of files) {
        activeIds.add(fileInfo.id);
        results.push(await processSessionFile(fileInfo, source));
        if (closed) return;
      }
    }

    // Prune sessions that dropped out of discovery.
    for (const id of Array.from(sessions.keys())) {
      if (!activeIds.has(id)) {
        sessions.delete(id);
      }
    }

    // A long log is read in bounded chunks. Take the next one right away instead of waiting for the poll,
    // but only while reading works: a log that can't be read any more must not keep the watcher spinning.
    if (results.some(({ entry, bytesRead }) => bytesRead > 0 && entry.tail.remaining > 0)) tickQueued = true;

    // Only once every log is read as far as this tick goes: agents' own logs settle their parents' tasks.
    for (const entry of sessions.values()) {
      if (entry.tail.remaining > 0) continue;
      results.push(await refreshRunningAgents(entry));
      if (closed) return;
    }

    if (globalReset) {
      idleRevision += 1;
      for (const entry of sessions.values()) {
        entry.revision += 1;
      }
    }

    syncWatchers();

    if (sessions.size === 0) {
      if (globalReset) notify('idle-roster', { type: 'snapshot', snapshot: buildFallbackIdleSnapshot() });
      return;
    }

    const snapshotFor = new Set(globalReset ? sessions.values() : []);
    for (const { entry, needsSnapshot, emitted, changed } of results) {
      if (!sessions.has(entry.draft.id)) continue;
      if (entry.tail.remaining > 0) {
        entry.unsent ||= changed; // Half-read history would replay old news as if it were live.
      } else if (needsSnapshot || entry.unsent) {
        snapshotFor.add(entry);
      } else if (!snapshotFor.has(entry)) {
        for (const event of emitted) notify(entry.draft.id, { type: 'delta', event });
      }
    }
    for (const entry of snapshotFor) {
      if (entry.tail.remaining > 0) {
        entry.unsent = true;
        continue;
      }
      entry.unsent = false;
      const id = entry.draft.id;
      if (hasListener(id)) notify(id, { type: 'snapshot', snapshot: buildSessionSnapshot(entry) });
    }
  }

  function tick() {
    if (closed) return Promise.resolve();
    if (tickInFlight) {
      tickQueued = true;
      return tickInFlight;
    }
    tickInFlight = runTick()
      .catch(() => {
        // Guard against unhandled promise rejections in background poll ticks.
      })
      .finally(() => {
        tickInFlight = null;
        if (tickQueued && !closed) {
          tickQueued = false;
          void tick();
        }
      });
    return tickInFlight;
  }

  /** An agent's own conversation is already a task of the session that launched it. */
  function isAgentConversation(entry) {
    return Boolean(findConversation(entry.draft.parentConversationId));
  }

  function lastActiveMs(entry) {
    // Until a log is read to its end, its last known record is old: go by the file's date.
    return entry.tail.remaining > 0 ? entry.mtimeMs : lastActivityMs(entry.draft);
  }

  /** This repo's sessions first, then by last activity. */
  function listSessions() {
    return Array.from(sessions.values())
      .filter((entry) => !isAgentConversation(entry))
      .map((entry) => ({
        entry,
        activeMs: lastActiveMs(entry),
        project: describeProject({ draft: entry.draft, watchedRoots, gitSummary, homeDir }),
      }))
      .sort((a, b) => Number(b.project.isWatchedRepo) - Number(a.project.isWatchedRepo) || b.activeMs - a.activeMs);
  }

  const ready = tick().then(() => {
    if (!closed && pollIntervalMs > 0) {
      pollTimer = setInterval(() => {
        void tick();
      }, pollIntervalMs);
    }
  });

  return {
    ready,
    watchedRepo,
    homeDir,
    tick,

    hasSession(sessionId) {
      return sessions.has(sessionId);
    },

    resolveDefaultSessionId() {
      // The first is this repo's most recent one or, when it has none, the most recent of all.
      return listSessions()[0]?.entry.draft.id ?? null;
    },

    getHealth() {
      return redactHealth(
        {
          ok: true,
          schemaVersion: '1.0',
          pid: process.pid,
          uptimeMs: Date.now() - startTimeMs,
          watchedRepoRedacted: redactPath(watchedRepo, 240, { homeDir }),
          sources: { ...sources },
          sessionCount: listSessions().length,
        },
        { homeDir },
      );
    },

    getSessions() {
      const summaries = listSessions().map(({ entry: { draft, source }, activeMs, project }) =>
        redactSessionSummary(
          {
            id: draft.id,
            label: draft.label,
            source,
            phase: draft.phase,
            updatedAt: new Date(activeMs).toISOString(),
            taskCount: draft.tasks.length,
            blockedCount: draft.tasks.filter((t) => t.status === 'blocked').length,
            repoName: project.repoName,
            repoPathRedacted: project.repoPathRedacted,
            branch: project.branch,
            isWatchedRepo: project.isWatchedRepo,
          },
          { homeDir },
        ),
      );
      return {
        sessions: summaries,
        defaultSessionId: summaries.length > 0 ? summaries[0].id : null,
      };
    },

    getSnapshot(sessionId) {
      if (sessionId) {
        const entry = sessions.get(sessionId);
        if (!entry) return null;
        return buildSessionSnapshot(entry);
      }
      const defaultId = this.resolveDefaultSessionId();
      if (defaultId) {
        const entry = sessions.get(defaultId);
        if (entry) return buildSessionSnapshot(entry);
      }
      return buildFallbackIdleSnapshot();
    },

    getEventsSince(sessionId, sinceSeq) {
      const entry = sessions.get(sessionId);
      if (!entry) return { events: [], needsSnapshot: true };
      const res = entry.ring.getSince(sinceSeq);
      return {
        events: res.events.map((e) => redactEvent(e, { homeDir })),
        needsSnapshot: res.needsSnapshot,
      };
    },

    subscribe(sessionId, callback) {
      const entry = { sessionId: sessionId || null, callback };
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },

    async close() {
      if (closed) return;
      closed = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      for (const w of fsWatchers.values()) {
        try {
          w.close();
        } catch {
          // Ignore close error.
        }
      }
      fsWatchers.clear();
      listeners.clear();
      if (tickInFlight) {
        await tickInFlight.catch(() => {});
      }
    },
  };
}
