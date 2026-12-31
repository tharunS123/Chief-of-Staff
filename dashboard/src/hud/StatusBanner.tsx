import { AlertTriangle, Info, PlaySquare, RefreshCw, WifiOff, X } from 'lucide-react';
import { formatRelativeTime } from '../lib/palette';
import type { ConnectionState } from '../lib/useMissionStore';
import type { HealthResponse } from '../types/mission';

interface StatusBannerProps {
  mode: 'demo' | 'live';
  connectionState: ConnectionState;
  errorMessage: string | null;
  offlineSince: string | null;
  watcherHealth: HealthResponse | null;
  taskCount: number;
  onRetryLive: () => void;
  onSwitchToDemo: () => void;
  onDismissError: () => void;
}

export function StatusBanner({
  mode,
  connectionState,
  errorMessage,
  offlineSince,
  watcherHealth,
  taskCount,
  onRetryLive,
  onSwitchToDemo,
  onDismissError,
}: StatusBannerProps) {
  const missingAllLogs =
    mode === 'live' &&
    watcherHealth !== null &&
    watcherHealth.sources.antigravity === 'missing' &&
    watcherHealth.sources.claude === 'missing';

  if (connectionState === 'offline') {
    return (
      <div
        role="status"
        className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-amber-400/40 bg-[#1a1510]/90 px-3.5 py-2 text-xs text-amber-100 shadow-glass backdrop-blur-md"
      >
        <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1">
          <span className="font-semibold text-amber-200">Offline / Stale</span>
          <span className="mx-1.5 text-amber-400/60">·</span>
          <span className="text-amber-100/90">
            {errorMessage ?? 'Local watcher unreachable at 127.0.0.1:4174.'}
            {offlineSince ? ` (since ${formatRelativeTime(offlineSince)})` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={onRetryLive}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-300/35 bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-100 transition hover:bg-amber-500/30"
        >
          <RefreshCw className="h-3 w-3" />
          Retry
        </button>
        <button
          type="button"
          onClick={onSwitchToDemo}
          className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-orange-400"
        >
          <PlaySquare className="h-3 w-3" />
          Demo Replay
        </button>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-rose-400/40 bg-[#1e1217]/92 px-3.5 py-2 text-xs text-rose-100 shadow-glass backdrop-blur-md"
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
        <span className="min-w-0 flex-1">{errorMessage}</span>
        <button
          type="button"
          onClick={onRetryLive}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-300/35 bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/30"
        >
          <RefreshCw className="h-3 w-3" />
          Retry
        </button>
        <button
          type="button"
          onClick={onDismissError}
          aria-label="Dismiss error banner"
          className="rounded-md p-1 text-rose-200/80 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (missingAllLogs) {
    return (
      <div
        role="status"
        className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-sky-400/30 bg-[#121a26]/88 px-3.5 py-2 text-xs text-sky-100 shadow-glass backdrop-blur-md"
      >
        <Info className="h-4 w-4 shrink-0 text-sky-300" />
        <span className="min-w-0 flex-1">
          No local Antigravity or Claude Code logs found yet. Showing repo specialist roster.
        </span>
        <button
          type="button"
          onClick={onSwitchToDemo}
          className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-orange-400"
        >
          <PlaySquare className="h-3 w-3" />
          Demo Replay
        </button>
      </div>
    );
  }

  if (mode === 'live' && taskCount === 0 && connectionState === 'live') {
    return (
      <div
        role="status"
        className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-500/35 bg-[#121822]/86 px-3.5 py-2 text-xs text-slate-200 shadow-glass backdrop-blur-md"
      >
        <Info className="h-4 w-4 shrink-0 text-slate-300" />
        <span className="min-w-0 flex-1">
          Waiting for tasks. Run <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px]">/chief-of-staff</code> in your session or explore Demo Replay.
        </span>
        <button
          type="button"
          onClick={onSwitchToDemo}
          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20"
        >
          Demo Replay
        </button>
      </div>
    );
  }

  return null;
}
