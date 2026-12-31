import { Pause, Play, RotateCcw } from 'lucide-react';
import type { ReplaySpeed } from '../lib/useMissionStore';
import { IconButton, PRIMARY_BUTTON } from './ui';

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
  const isAtEnd = frameIndex >= frameCount - 1;

  return (
    <section aria-label="Replay controls">
      <p className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-orange-200">{frameLabel}</span>
        <span className="shrink-0 tabular-nums text-slate-400">
          {frameIndex + 1}/{frameCount}
        </span>
      </p>
      {/* Always two lines tall, so the controls stay put from step to step. */}
      <p className="mt-0.5 min-h-8 text-xs leading-4 text-slate-300">{frameCaption}</p>

      <input
        type="range"
        data-replay-slider
        min={0}
        max={Math.max(0, frameCount - 1)}
        value={frameIndex}
        onChange={(event) => onScrub(Number(event.target.value))}
        aria-label="Replay step"
        aria-valuetext={`Step ${frameIndex + 1} of ${frameCount}, ${frameLabel}`}
        className="scrubber mt-2 w-full"
      />

      <div className="mt-2 flex items-center gap-1">
        {isAtEnd ? (
          <button
            type="button"
            onClick={onRestart}
            title="Replay from start (Space)"
            className={`${PRIMARY_BUTTON} h-9 px-3 text-xs`}
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Replay from start
          </button>
        ) : (
          <>
            <PlayButton isPlaying={isPlaying} onClick={onTogglePlay} />
            <IconButton label="Replay from start" onClick={onRestart}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
            </IconButton>
          </>
        )}

        <div
          role="group"
          aria-label="Replay speed"
          className="ml-auto flex items-center gap-0.5 rounded-lg bg-hud-sunken p-0.5"
        >
          {SPEEDS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={speed === option}
              onClick={() => onSetSpeed(option)}
              className={`h-7 min-w-8 rounded-md px-1.5 text-[11px] font-semibold transition ${
                speed === option
                  ? 'bg-orange-500 text-slate-950'
                  : 'text-slate-300 hover:bg-hud-raised hover:text-white'
              }`}
            >
              {option}x
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Also sits in the phone's bottom bar. */
export function PlayButton({ isPlaying, onClick }: { isPlaying: boolean; onClick: () => void }) {
  const label = isPlaying ? 'Pause' : 'Play';
  return (
    <button
      type="button"
      aria-label={label}
      title={`${label} (Space)`}
      onClick={onClick}
      className={`${PRIMARY_BUTTON} h-9 w-9 shrink-0`}
    >
      {isPlaying ? (
        <Pause aria-hidden="true" className="h-4 w-4" />
      ) : (
        <Play aria-hidden="true" className="h-4 w-4" />
      )}
    </button>
  );
}
