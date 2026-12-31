import type {
  ApiError,
  HealthResponse,
  MissionControlSnapshot,
  MissionEvent,
  SessionsResponse,
  SessionSummary,
} from '../types/mission';

const HEALTH_TIMEOUT_MS = 3_000;
const SESSIONS_TIMEOUT_MS = 10_000;
/** Long logs can take a while to read; a slow answer is not a dead watcher. */
const SNAPSHOT_TIMEOUT_MS = 20_000;

export type MissionErrorCode =
  | ApiError['error']['code']
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'UNREACHABLE'
  | 'INVALID_PAYLOAD'
  | 'HTTP_ERROR';

export class MissionApiError extends Error {
  public readonly status: number;
  public readonly code: MissionErrorCode;
  public readonly retryable: boolean;

  constructor(
    message: string,
    options: { status: number; code: MissionErrorCode; retryable: boolean },
  ) {
    super(message);
    this.name = 'MissionApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
  }

  /** True when nothing answered, as opposed to the watcher answering with a problem. */
  get isUnreachable(): boolean {
    return this.code === 'NETWORK_ERROR' || this.code === 'TIMEOUT' || this.code === 'UNREACHABLE';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isApiErrorBody(value: unknown): value is ApiError {
  if (!isRecord(value) || !isRecord(value.error)) return false;
  return typeof value.error.message === 'string' && typeof value.error.code === 'string';
}

export function isValidSnapshot(value: unknown): value is MissionControlSnapshot {
  if (!isRecord(value)) return false;
  return (
    value.schemaVersion === '1.0' &&
    (value.mode === 'demo' || value.mode === 'live') &&
    typeof value.revision === 'number' &&
    isRecord(value.session) &&
    isRecord(value.session.git) &&
    Array.isArray(value.agents) &&
    Array.isArray(value.tasks) &&
    Array.isArray(value.recentEvents) &&
    Array.isArray(value.warnings) &&
    isRecord(value.counts)
  );
}

export function isValidEvent(value: unknown): value is MissionEvent {
  return (
    isRecord(value) &&
    typeof value.seq === 'number' &&
    typeof value.kind === 'string' &&
    typeof value.timestamp === 'string'
  );
}

/** Fills fields an older watcher does not send, and drops rows that cannot be opened. */
export function normalizeSessionSummary(value: unknown): SessionSummary | null {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id === '') return null;
  const text = (field: unknown): string => (typeof field === 'string' ? field : '');
  const count = (field: unknown): number => (typeof field === 'number' && field > 0 ? field : 0);
  return {
    id: value.id,
    label: text(value.label),
    source: value.source === 'antigravity' ? 'antigravity' : 'claude',
    phase: (text(value.phase) || 'orient') as SessionSummary['phase'],
    updatedAt: text(value.updatedAt),
    taskCount: count(value.taskCount),
    blockedCount: count(value.blockedCount),
    repoName: text(value.repoName),
    repoPathRedacted: text(value.repoPathRedacted),
    branch: text(value.branch) || null,
    isWatchedRepo: value.isWatchedRepo === true,
  };
}

function invalidPayload(message: string, status = 200): MissionApiError {
  return new MissionApiError(message, { status, code: 'INVALID_PAYLOAD', retryable: true });
}

async function fetchJson(
  url: string,
  options: { signal?: AbortSignal; timeoutMs: number },
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);

  const forwardAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Request aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: unknown = null;
    let isJson = true;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      isJson = false;
    }

    if (!response.ok) {
      if (isApiErrorBody(parsed)) {
        throw new MissionApiError(parsed.error.message, {
          status: response.status,
          code: parsed.error.code,
          retryable: Boolean(parsed.error.retryable),
        });
      }
      // The dev proxy answers 5xx on its own when the watcher is down.
      const isProxyFailure = response.status >= 500;
      throw new MissionApiError(`Watcher request failed (${response.status}).`, {
        status: response.status,
        code: isProxyFailure ? 'UNREACHABLE' : 'HTTP_ERROR',
        retryable: isProxyFailure,
      });
    }

    if (!isJson) throw invalidPayload('Watcher returned malformed JSON.', response.status);
    return parsed;
  } catch (err) {
    if (err instanceof MissionApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (!timedOut) throw err;
      throw new MissionApiError('Watcher request timed out.', {
        status: 0,
        code: 'TIMEOUT',
        retryable: true,
      });
    }
    throw new MissionApiError('Live Watcher is unreachable.', {
      status: 0,
      code: 'NETWORK_ERROR',
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const data = await fetchJson('/api/health', { signal, timeoutMs: HEALTH_TIMEOUT_MS });
  if (!isRecord(data) || data.ok !== true || !isRecord(data.sources)) {
    throw invalidPayload('Invalid /api/health payload.');
  }
  return data as unknown as HealthResponse;
}

export async function fetchSessions(signal?: AbortSignal): Promise<SessionsResponse> {
  const data = await fetchJson('/api/sessions', { signal, timeoutMs: SESSIONS_TIMEOUT_MS });
  if (!isRecord(data) || !Array.isArray(data.sessions)) {
    throw invalidPayload('Invalid /api/sessions payload.');
  }
  return {
    sessions: data.sessions
      .map(normalizeSessionSummary)
      .filter((session): session is SessionSummary => session !== null),
    defaultSessionId: typeof data.defaultSessionId === 'string' ? data.defaultSessionId : null,
  };
}

export async function fetchSnapshot(
  sessionId?: string | null,
  signal?: AbortSignal,
): Promise<MissionControlSnapshot> {
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
  const data = await fetchJson(`/api/snapshot${query}`, { signal, timeoutMs: SNAPSHOT_TIMEOUT_MS });
  if (!isValidSnapshot(data)) throw invalidPayload('Invalid /api/snapshot payload.');
  return data;
}

export function buildEventsUrl(sessionId?: string | null, sinceSeq?: number): string {
  const params = new URLSearchParams();
  if (sessionId) params.set('sessionId', sessionId);
  if (typeof sinceSeq === 'number' && sinceSeq > 0) {
    params.set('sinceSeq', String(sinceSeq));
  }
  const qs = params.toString();
  return qs ? `/api/events?${qs}` : '/api/events';
}

export function getReconnectDelayMs(attempt: number): number {
  const exp = Math.min(15_000, 1000 * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.floor(Math.random() * 400);
  return exp + jitter;
}
