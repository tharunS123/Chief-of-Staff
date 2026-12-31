import type {
  ApiError,
  HealthResponse,
  MissionControlSnapshot,
  SessionsResponse,
} from '../types/mission';

const DEFAULT_TIMEOUT_MS = 1800;

export class MissionApiError extends Error {
  public readonly status: number;
  public readonly code: ApiError['error']['code'] | 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_PAYLOAD';
  public readonly retryable: boolean;

  constructor(
    message: string,
    options: {
      status: number;
      code: MissionApiError['code'];
      retryable: boolean;
    },
  ) {
    super(message);
    this.name = 'MissionApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isApiErrorBody(value: unknown): value is ApiError {
  if (!isRecord(value) || !isRecord(value.error)) return false;
  return typeof value.error.message === 'string' && typeof value.error.code === 'string';
}

function isValidSnapshot(value: unknown): value is MissionControlSnapshot {
  if (!isRecord(value)) return false;
  return (
    value.schemaVersion === '1.0' &&
    (value.mode === 'demo' || value.mode === 'live') &&
    typeof value.revision === 'number' &&
    isRecord(value.session) &&
    Array.isArray(value.agents) &&
    Array.isArray(value.tasks) &&
    Array.isArray(value.recentEvents) &&
    isRecord(value.counts)
  );
}

async function fetchJson(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<unknown> {
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (options?.signal) {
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
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new MissionApiError('Watcher returned malformed JSON.', {
          status: response.status,
          code: 'INVALID_PAYLOAD',
          retryable: true,
        });
      }
    }

    if (!response.ok) {
      if (isApiErrorBody(parsed)) {
        throw new MissionApiError(parsed.error.message, {
          status: response.status,
          code: parsed.error.code,
          retryable: Boolean(parsed.error.retryable),
        });
      }
      throw new MissionApiError(`Watcher request failed (${response.status}).`, {
        status: response.status,
        code: 'INTERNAL_ERROR',
        retryable: response.status >= 500,
      });
    }

    return parsed;
  } catch (err) {
    if (err instanceof MissionApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (timedOut) {
        throw new MissionApiError('Watcher request timed out.', {
          status: 0,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw err;
    }
    throw new MissionApiError('Local watcher is unreachable at 127.0.0.1:4174.', {
      status: 0,
      code: 'NETWORK_ERROR',
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', forwardAbort);
    }
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const data = await fetchJson('/api/health', { signal, timeoutMs: 1200 });
  if (!isRecord(data) || data.ok !== true || !isRecord(data.sources)) {
    throw new MissionApiError('Invalid /api/health payload.', {
      status: 200,
      code: 'INVALID_PAYLOAD',
      retryable: true,
    });
  }
  return data as unknown as HealthResponse;
}

export async function fetchSessions(signal?: AbortSignal): Promise<SessionsResponse> {
  const data = await fetchJson('/api/sessions', { signal });
  if (!isRecord(data) || !Array.isArray(data.sessions)) {
    throw new MissionApiError('Invalid /api/sessions payload.', {
      status: 200,
      code: 'INVALID_PAYLOAD',
      retryable: true,
    });
  }
  return data as unknown as SessionsResponse;
}

export async function fetchSnapshot(
  sessionId?: string | null,
  signal?: AbortSignal,
): Promise<MissionControlSnapshot> {
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
  const data = await fetchJson(`/api/snapshot${query}`, { signal });
  if (!isValidSnapshot(data)) {
    throw new MissionApiError('Invalid /api/snapshot payload.', {
      status: 200,
      code: 'INVALID_PAYLOAD',
      retryable: true,
    });
  }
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
