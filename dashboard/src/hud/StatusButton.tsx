import { PanelRightOpen } from 'lucide-react';
import type { StatusTone } from './missionStatus';

const TONES: Record<StatusTone, { dot: string; button: string }> = {
  'needs-you': {
    dot: 'bg-amber-400',
    button: 'border-amber-400/60 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30',
  },
  working: { dot: 'bg-blue-500', button: '' },
  verifying: { dot: 'bg-sky-400', button: '' },
  queued: { dot: 'bg-slate-400', button: '' },
  done: { dot: 'bg-green-500', button: '' },
  idle: { dot: 'bg-slate-500', button: '' },
};

const QUIET = 'border-hud-line-strong bg-hud-raised text-slate-100 hover:border-slate-400';

/** Stands in for the closed sidebar: the one thing worth knowing, and the way back in. */
export function StatusButton({
  text,
  tone,
  onClick,
  isFullWidth = false,
}: {
  text: string;
  tone: StatusTone;
  onClick: () => void;
  isFullWidth?: boolean;
}) {
  const style = TONES[tone];
  return (
    <button
      type="button"
      data-focus-id="status-button"
      aria-label={`${text}. Show sidebar`}
      title="Show sidebar"
      onClick={onClick}
      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition ${
        isFullWidth ? 'h-10 flex-1' : 'ml-1 h-9'
      } ${style.button || QUIET}`}
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${style.dot}`} />
      {text}
      <PanelRightOpen aria-hidden="true" className={`h-4 w-4 ${isFullWidth ? 'ml-auto' : ''}`} />
    </button>
  );
}
