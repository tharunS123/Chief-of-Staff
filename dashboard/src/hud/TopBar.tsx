import { Box, Images, Layers, Sparkles, RotateCcw, Radio, PlaySquare, WifiOff, Loader2 } from 'lucide-react';
import type { ConnectionState } from '../lib/useMissionStore';

export type ColonyViewMode = 'hybrid' | 'diorama' | '3d';

interface TopBarProps {
  connectionState: ConnectionState;
  repoName: string;
  branch: string | null;
  viewMode?: ColonyViewMode;
  onChangeViewMode?: (mode: ColonyViewMode) => void;
  onResetView: () => void;
  onOpenGallery?: () => void;
}

export function TopBar({
  connectionState,
  repoName,
  branch,
  viewMode = 'hybrid',
  onChangeViewMode,
  onResetView,
  onOpenGallery,
}: TopBarProps) {
  const pill = (() => {
    switch (connectionState) {
      case 'live':
        return {
          icon: <Radio className="h-3 w-3 text-emerald-400" />,
          label: 'Live Watcher',
          cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
        };
      case 'loading':
        return {
          icon: <Loader2 className="h-3 w-3 animate-spin text-sky-300" />,
          label: 'Connecting',
          cls: 'border-sky-400/35 bg-sky-500/15 text-sky-200',
        };
      case 'offline':
        return {
          icon: <WifiOff className="h-3 w-3 text-amber-300" />,
          label: 'Offline / Stale',
          cls: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
        };
      case 'error':
        return {
          icon: <WifiOff className="h-3 w-3 text-rose-300" />,
          label: 'Watcher Error',
          cls: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
        };
      case 'demo':
      default:
        return {
          icon: <PlaySquare className="h-3 w-3 text-orange-300" />,
          label: 'Demo Replay',
          cls: 'border-orange-400/35 bg-orange-500/15 text-orange-200',
        };
    }
  })();

  return (
    <header className="pointer-events-none fixed left-4 top-4 z-20 flex flex-wrap items-center gap-2">
      <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-[#121822]/80 px-3.5 py-2 shadow-glass backdrop-blur-md">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-purple-500 to-orange-500 text-xs font-bold text-white shadow">
          CS
        </div>
        <div>
          <h1 className="text-sm font-semibold leading-tight tracking-tight text-white">
            Chief of Staff
          </h1>
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">
            Mission Control
          </p>
        </div>
        <span className="h-6 w-px bg-white/10" aria-hidden="true" />
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${pill.cls}`}
        >
          {pill.icon}
          {pill.label}
        </span>
      </div>

      {onChangeViewMode && (
        <div
          role="group"
          aria-label="Colony view mode"
          className="pointer-events-auto inline-flex items-center gap-0.5 rounded-xl border border-white/12 bg-[#121822]/80 p-1 shadow-glass backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => onChangeViewMode('hybrid')}
            aria-pressed={viewMode === 'hybrid'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              viewMode === 'hybrid'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Hybrid
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('diorama')}
            aria-pressed={viewMode === 'diorama'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              viewMode === 'diorama'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Diorama
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('3d')}
            aria-pressed={viewMode === '3d'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              viewMode === '3d'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            3D
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={onResetView}
        aria-label="Reset camera view"
        className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#121822]/75 px-3 py-2 text-xs font-medium text-slate-200 shadow-glass backdrop-blur-md transition hover:border-white/25 hover:bg-[#1a2230]/90 hover:text-white"
      >
        <RotateCcw className="h-3.5 w-3.5 text-slate-300" />
        Reset View
      </button>

      {onOpenGallery && (
        <button
          type="button"
          onClick={onOpenGallery}
          aria-label="Open 3D render gallery"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-purple-400/25 bg-[#121822]/78 px-3 py-2 text-xs font-medium text-purple-100 shadow-glass backdrop-blur-md transition hover:border-purple-400/50 hover:bg-purple-500/20 hover:text-white"
        >
          <Images className="h-3.5 w-3.5 text-purple-300" />
          Renders
        </button>
      )}

      <div className="pointer-events-none hidden items-center gap-2 rounded-xl border border-white/10 bg-[#121822]/60 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur-sm lg:flex">
        <span className="font-mono text-slate-400">{repoName}</span>
        {branch && (
          <>
            <span className="text-slate-600">/</span>
            <span className="font-mono text-orange-300">{branch}</span>
          </>
        )}
        <span className="mx-1 text-slate-600">·</span>
        <span className="text-slate-400">
          <kbd className="rounded bg-white/10 px-1 py-0.5 font-mono text-[10px] text-slate-200">Esc</kbd> reset
        </span>
        <span className="text-slate-400">
          <kbd className="rounded bg-white/10 px-1 py-0.5 font-mono text-[10px] text-slate-200">Space</kbd> play
        </span>
      </div>
    </header>
  );
}
