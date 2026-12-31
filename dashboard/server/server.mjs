import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMissionWatcher, SESSION_ID_RE } from './watcher.mjs';

const BIND_HOST = '127.0.0.1';
const DEFAULT_PORT = 4174;
const DEFAULT_KEEPALIVE_MS = 15000;
const MAX_SSE_CLIENTS = 16;

const ALLOWED_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

function parseHostname(hostHeader) {
  if (typeof hostHeader !== 'string') return '';
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return '';

  // Bracketed IPv6 literal with optional port: [::1] or [::1]:4174
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return '';
    const after = trimmed.slice(closeIdx + 1);
    if (after && !/^:\d+$/.test(after)) return '';
    return trimmed.slice(0, closeIdx + 1);
  }

  // Hostname or IPv4 with optional port
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx === -1) return trimmed;
  const host = trimmed.slice(0, colonIdx);
  const port = trimmed.slice(colonIdx + 1);
  if (!/^\d+$/.test(port)) return '';
  return host;
}

function sendJson(res, statusCode, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendError(res, statusCode, code, message, retryable = false, extraHeaders = {}) {
  sendJson(
    res,
    statusCode,
    {
      error: {
        code,
        message,
        retryable,
      },
    },
    extraHeaders,
  );
}

function parseNonNegativeInt(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (!/^\d+$/.test(String(raw))) return Number.NaN;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return Number.NaN;
  return parsed;
}

function formatSseFrame({ id, event, data }) {
  const parts = [];
  if (id !== undefined && id !== null) parts.push(`id: ${id}`);
  if (event) parts.push(`event: ${event}`);
  parts.push(`data: ${JSON.stringify(data)}`);
  return `${parts.join('\n')}\n\n`;
}

function safeWrite(res, chunk) {
  try {
    if (res.destroyed || res.writableEnded) return false;
    res.write(chunk);
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates the loopback-only HTTP + SSE Mission Control server.
 */
export function createMissionServer(options = {}) {
  const port = typeof options.port === 'number'
    ? options.port
    : Number.parseInt(process.env.COS_WATCHER_PORT || String(DEFAULT_PORT), 10) || DEFAULT_PORT;
  const keepaliveMs = typeof options.keepaliveMs === 'number' ? options.keepaliveMs : DEFAULT_KEEPALIVE_MS;
  const maxSseClients = typeof options.maxSseClients === 'number' ? options.maxSseClients : MAX_SSE_CLIENTS;

  const watcher = options.watcher || createMissionWatcher(options);
  const sseClients = new Map(); // clientId -> { res, cleanup }
  let nextClientId = 1;

  function registerSseClient(res, cleanupFn) {
    // Evict oldest connected stream on overflow.
    while (sseClients.size >= maxSseClients) {
      const oldestKey = sseClients.keys().next().value;
      const oldest = sseClients.get(oldestKey);
      if (oldest) {
        sseClients.delete(oldestKey);
        oldest.cleanup(true);
      }
    }

    const id = nextClientId;
    nextClientId += 1;
    let cleaned = false;

    const cleanup = (endResponse = false) => {
      if (cleaned) return;
      cleaned = true;
      sseClients.delete(id);
      cleanupFn();
      if (endResponse && !res.destroyed && !res.writableEnded) {
        try {
          res.end();
        } catch {
          // Ignore error closing evicted stream.
        }
      }
    };

    sseClients.set(id, { res, cleanup });
    return cleanup;
  }

  function resolveTargetSession(url, res, { allowIdle = true } = {}) {
    const hasParam = url.searchParams.has('sessionId');
    if (!hasParam) {
      const defaultId = watcher.resolveDefaultSessionId();
      if (!defaultId && !allowIdle) {
        sendError(res, 404, 'NOT_FOUND', 'No active sessions available.', false);
        return { ok: false };
      }
      return { ok: true, sessionId: defaultId, explicit: false };
    }

    const rawId = url.searchParams.get('sessionId') ?? '';
    if (!SESSION_ID_RE.test(rawId)) {
      sendError(
        res,
        400,
        'INVALID_SESSION_ID',
        'sessionId must match /^[a-zA-Z0-9_-]{1,80}$/.',
        false,
      );
      return { ok: false };
    }

    if (!watcher.hasSession(rawId)) {
      sendError(
        res,
        404,
        'NOT_FOUND',
        `Session '${rawId}' was not found in the active watcher registry.`,
        false,
      );
      return { ok: false };
    }

    return { ok: true, sessionId: rawId, explicit: true };
  }

  /** Missed deltas when the client can resume, otherwise a full snapshot. */
  function buildInitialFrames(sessionId, sinceSeq) {
    if (sinceSeq !== null && sessionId) {
      const resume = watcher.getEventsSince(sessionId, sinceSeq);
      if (!resume.needsSnapshot) {
        return resume.events.map((evt) => formatSseFrame({ id: evt.seq, event: 'delta', data: evt }));
      }
    }
    const snap = watcher.getSnapshot(sessionId || undefined);
    return snap ? [formatSseFrame({ id: snap.revision, event: 'snapshot', data: snap })] : null;
  }

  async function handleRequest(req, res) {
    try {
      // 1. Strict DNS-rebinding Host header check
      const hostname = parseHostname(req.headers.host);
      if (!ALLOWED_HOSTNAMES.has(hostname)) {
        sendError(
          res,
          403,
          'FORBIDDEN_HOST',
          'Requests must use a loopback Host header (127.0.0.1, localhost, or [::1]).',
          false,
        );
        return;
      }

      // 2. Strictly read-only: GET only
      if (req.method !== 'GET') {
        sendError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          `Method '${req.method}' is not allowed. This server is strictly read-only (GET only).`,
          false,
          { Allow: 'GET' },
        );
        return;
      }

      let url;
      try {
        url = new URL(req.url || '/', `http://${BIND_HOST}:${port}`);
      } catch {
        sendError(res, 400, 'BAD_REQUEST', 'Malformed request URL.', false);
        return;
      }

      await watcher.ready;

      // 3. Route dispatch
      if (url.pathname === '/api/health') {
        sendJson(res, 200, watcher.getHealth());
        return;
      }

      if (url.pathname === '/api/sessions') {
        sendJson(res, 200, watcher.getSessions());
        return;
      }

      if (url.pathname === '/api/snapshot') {
        const resolved = resolveTargetSession(url, res, { allowIdle: true });
        if (!resolved.ok) return;
        const snapshot = watcher.getSnapshot(resolved.sessionId || undefined);
        if (!snapshot) {
          sendError(res, 404, 'NOT_FOUND', 'Snapshot not found.', false);
          return;
        }
        sendJson(res, 200, snapshot);
        return;
      }

      if (url.pathname === '/api/events') {
        const resolved = resolveTargetSession(url, res, { allowIdle: true });
        if (!resolved.ok) return;

        const rawSince = url.searchParams.get('sinceSeq') ?? req.headers['last-event-id'] ?? null;
        const sinceSeq = parseNonNegativeInt(rawSince);
        if (Number.isNaN(sinceSeq)) {
          sendError(res, 400, 'BAD_REQUEST', 'sinceSeq / Last-Event-ID must be a non-negative integer.', false);
          return;
        }

        // Built before the headers go out, so a failure can still be answered with an ApiError.
        const initialFrames = buildInitialFrames(resolved.sessionId, sinceSeq);
        if (!initialFrames) {
          sendError(res, 404, 'NOT_FOUND', 'Snapshot not found.', false);
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
        });
        if (typeof res.flushHeaders === 'function') {
          res.flushHeaders();
        }

        const targetSessionId = resolved.sessionId || 'idle-roster';

        const keepaliveTimer = setInterval(() => {
          if (!safeWrite(res, `: keepalive ${Date.now()}\n\n`)) {
            cleanup(true);
          }
        }, keepaliveMs);

        const unsubscribe = watcher.subscribe(resolved.sessionId || null, (msg) => {
          if (resolved.sessionId && msg.type === 'delta' && msg.event?.sessionId === resolved.sessionId) {
            if (!safeWrite(res, formatSseFrame({ id: msg.event.seq, event: 'delta', data: msg.event }))) {
              cleanup(true);
            }
          } else if (msg.type === 'snapshot') {
            const snap = msg.snapshot;
            if (!resolved.sessionId || snap?.session?.id === targetSessionId) {
              if (!safeWrite(res, formatSseFrame({ id: snap.revision, event: 'snapshot', data: snap }))) {
                cleanup(true);
              }
            }
          } else if (!resolved.sessionId && msg.type === 'delta') {
            if (!safeWrite(res, formatSseFrame({ id: msg.event.seq, event: 'delta', data: msg.event }))) {
              cleanup(true);
            }
          }
        });

        const cleanup = registerSseClient(res, () => {
          clearInterval(keepaliveTimer);
          unsubscribe();
        });

        req.on('close', () => cleanup(false));
        res.on('close', () => cleanup(false));
        res.on('error', () => cleanup(false));

        if (!initialFrames.every((frame) => safeWrite(res, frame))) {
          cleanup(true);
        }
        return;
      }

      sendError(res, 404, 'NOT_FOUND', `Route '${url.pathname}' not found.`, false);
    } catch {
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error.', true);
      } else if (!res.destroyed && !res.writableEnded) {
        try {
          res.end();
        } catch {
          // Ignore error closing stream after failure.
        }
      }
    }
  }

  // Node would answer a missing Host header itself, with an empty body. handleRequest() answers it with an ApiError.
  const server = http.createServer({ requireHostHeader: false }, (req, res) => {
    void handleRequest(req, res);
  });

  // Requests Node can't parse never reach handleRequest(), but still get an ApiError body.
  server.on('clientError', (err, socket) => {
    if (err?.code === 'ECONNRESET' || !socket.writable) {
      socket.destroy();
      return;
    }
    const payload = JSON.stringify({
      error: { code: 'BAD_REQUEST', message: 'Malformed HTTP request.', retryable: false },
    });
    socket.end(
      'HTTP/1.1 400 Bad Request\r\nContent-Type: application/json; charset=utf-8\r\n'
      + `Content-Length: ${Buffer.byteLength(payload)}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n${payload}`,
    );
  });

  function listen() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        resolve({
          host: BIND_HOST,
          port: typeof addr === 'object' && addr ? addr.port : port,
        });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, BIND_HOST);
    });
  }

  async function close() {
    for (const client of Array.from(sseClients.values())) {
      client.cleanup(true);
    }
    sseClients.clear();
    await watcher.close();
    if (server.listening) {
      await new Promise((resolve) => {
        server.close(() => resolve());
      });
    }
  }

  return {
    server,
    watcher,
    listen,
    close,
    getClientCount: () => sseClients.size,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const mission = createMissionServer();
  mission
    .listen()
    .then(({ host, port }) => {
      console.log(`Mission Control live watcher listening on http://${host}:${port}`);
    })
    .catch((err) => {
      console.error(`Failed to start watcher server: ${err?.message || err}`);
      process.exitCode = 1;
    });

  const shutdown = () => {
    void mission.close().then(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
