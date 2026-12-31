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
  createSessionDraft,
  createTailState,
  discoverAntigravityTranscripts,
  readJsonlIncremental,
} from './parsers/antigravity.mjs';
import {
  buildIdleSnapshot,
  buildSnapshot,
  createEventRingBuffer,
} from './parsers/builder.mjs';
import { applyClaudeRecord, discoverClaudeLogs } from './parsers/claude.mjs';
import { loadAgentManifests } from './parsers/frontmatter.mjs';
import { createGitReader, unavailableGitSummary } from './parsers/git.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEBOUNCE_MS = 120;
const MANIFEST_RELOAD_INTERVAL_MS = 10000;

export const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function parseHostPath(watchedRepo, homeDir) {
  return path.resolve(watchedRepo || process.env.COS_WATCHED_REPO || path.resolve(__dirname, '../..'));
}

/**
 * Creates the strictly read-only Live Watcher coordinator.
 */
export function createMissionWatcher(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const watchedRepo = parseHostPath(options.watchedRepo, homeDir);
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
   * }
   */
  const sessions = new Map();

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
    const draft = createSessionDraft({
      id: fileInfo.id,
      source,
      filePath: fileInfo.filePath,
      mtimeMs: fileInfo.mtimeMs,
    });
    return {
      source,
      filePath: fileInfo.filePath,
      tail: createTailState(fileInfo.filePath),
      draft,
      ring: createEventRingBuffer(100),
      revision: 1,
      mtimeMs: fileInfo.mtimeMs,
    };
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
      return { changed: isNew, needsSnapshot: isNew, emitted: [] };
    }

    let needsSnapshot = isNew;
    if (readResult.reset) {
      entry.draft = createSessionDraft({
        id: fileInfo.id,
        source,
        filePath: fileInfo.filePath,
        mtimeMs: fileInfo.mtimeMs,
      });
      entry.ring.clear();
      needsSnapshot = true;
    }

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
        kind: 'warning',
        phase: entry.draft.phase,
        timestamp: new Date().toISOString(),
        summary: msg,
        payload: { skippedLines: readResult.skippedLines },
      });
    }

    const emitted = [];
    if (rawEvents.length > 0) {
      for (const evtDraft of rawEvents) {
        const stored = redactEvent(entry.ring.push(evtDraft, entry.draft.id), { homeDir });
        emitted.push(stored);
      }
    }

    const changed = needsSnapshot || readResult.bytesRead > 0 || emitted.length > 0;
    if (changed) {
      entry.revision += 1;
    }

    return { entry, changed, needsSnapshot, emitted };
  }

  function buildSessionSnapshot(entry) {
    return buildSnapshot({
      draft: entry.draft,
      manifestAgents,
      gitSummary,
      watchedRepo,
      homeDir,
      revision: entry.revision,
      recentEvents: entry.ring.getAll(),
      warnings: manifestWarnings,
    });
  }

  function buildFallbackIdleSnapshot() {
    return buildIdleSnapshot({
      manifestAgents,
      gitSummary,
      watchedRepo,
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
      discoverAntigravityTranscripts({ homeDir, antigravityRoot }),
      discoverClaudeLogs({ homeDir, claudeRoot }),
    ]);
    if (closed) return;

    sources.antigravity = agDisc.status;
    sources.claude = ccDisc.status;

    const activeIds = new Set();
    const pendingNotifications = [];

    for (const fileInfo of agDisc.files) {
      activeIds.add(fileInfo.id);
      const res = await processSessionFile(fileInfo, 'antigravity');
      if (closed) return;
      if (res.entry && (res.changed || res.emitted.length > 0)) {
        pendingNotifications.push(res);
      }
    }

    for (const fileInfo of ccDisc.files) {
      activeIds.add(fileInfo.id);
      const res = await processSessionFile(fileInfo, 'claude');
      if (closed) return;
      if (res.entry && (res.changed || res.emitted.length > 0)) {
        pendingNotifications.push(res);
      }
    }

    // Prune sessions that dropped out of discovery.
    for (const id of Array.from(sessions.keys())) {
      if (!activeIds.has(id)) {
        sessions.delete(id);
      }
    }

    if (globalReset) {
      idleRevision += 1;
      for (const entry of sessions.values()) {
        entry.revision += 1;
      }
    }

    syncWatchers();

    if (globalReset) {
      if (sessions.size === 0) {
        notify('idle-roster', { type: 'snapshot', snapshot: buildFallbackIdleSnapshot() });
      } else {
        for (const [id, entry] of sessions.entries()) {
          notify(id, { type: 'snapshot', snapshot: buildSessionSnapshot(entry) });
        }
      }
      return;
    }

    for (const res of pendingNotifications) {
      const id = res.entry.draft.id;
      if (res.needsSnapshot) {
        notify(id, { type: 'snapshot', snapshot: buildSessionSnapshot(res.entry) });
      } else if (res.emitted.length > 0) {
        for (const evt of res.emitted) {
          notify(id, { type: 'delta', event: evt });
        }
      }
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

  function getSortedSessions() {
    return Array.from(sessions.values()).sort((a, b) => {
      const ta = Date.parse(a.draft.updatedAt) || 0;
      const tb = Date.parse(b.draft.updatedAt) || 0;
      if (tb !== ta) return tb - ta;
      return b.mtimeMs - a.mtimeMs;
    });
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
      const sorted = getSortedSessions();
      return sorted.length > 0 ? sorted[0].draft.id : null;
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
          sessionCount: sessions.size,
        },
        { homeDir },
      );
    },

    getSessions() {
      const sorted = getSortedSessions();
      const summaries = sorted.map((entry) =>
        redactSessionSummary(
          {
            id: entry.draft.id,
            label: entry.draft.label || entry.draft.id,
            source: entry.source,
            phase: entry.draft.phase || 'orient',
            updatedAt: entry.draft.updatedAt,
            taskCount: entry.draft.tasks.length,
            blockedCount: entry.draft.tasks.filter((t) => t.status === 'blocked').length,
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
