import { Pause, Play, RotateCcw } from 'lucide-react';
import type { ReplaySpeed } from '../lib/useMissionStore';

interface ReplayControlsProps {
  isPlaying: boolean;
  speed: ReplaySpeed;
  frameIndex: number;
  frameCount: number;
  frameLabel: string;
  frameCaption: string;
  onTogglePlay: () => void;
  onSetSpeed: (speed: ReplaySpeed) => void;
  onRestart: () => void;
  onScrub: (index: number) => void;
}

const SPEEDS: ReadonlyArray<ReplaySpeed> = [1, 2, 4];

export function ReplayControls({
  isPlaying,
  speed,
  frameIndex,
  frameCount,
  frameLabel,
  frameCaption,
  onTogglePlay,
  onSetSpeed,
  onRestart,
  onScrub,
}: ReplayControlsProps) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#0d1117]/65 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white shadow transition hover:bg-orange-400"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />}
          </button>
          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart replay"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 p-0.5" role="group" aria-label="Replay speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSetSpeed(s)}
              aria-pressed={speed === s}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                speed === s
                  ? 'bg-orange-500/90 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>

        <span className="font-mono text-[11px] text-slate-300">
          {frameIndex + 1}/{frameCount}
        </span>
      </div>

      <div className="mt-2.5">
        <input
          type="range"
          min={0}
          max={Math.max(0, frameCount - 1)}
          value={frameIndex}
          onChange={(e) => onScrub(Number(e.target.value))}
          aria-label="Replay step scrubber"
          className="scrubber w-full"
        />
        <div className="mt-1.5 flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-semibold text-orange-200">{frameLabel}</span>
          <span className="truncate text-right text-[10px] text-slate-400" title={frameCaption}>
            {frameCaption}
          </span>
        </div>
      </div>
    </div>
  );
}
