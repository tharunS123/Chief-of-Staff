import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
  formatExactTime,
  formatRelativeTime,
  shortAgentLabel,
  STATUS_STYLES,
} from '../lib/palette';
import { BOT_RENDER, getAgentRender, hasCustomAgentCutout, type RenderAsset } from '../lib/renders';
import type { TaskNode, TaskStatus } from '../types/mission';

/** Shared look of the HUD's controls. Orange carries dark text: white on it fails WCAG AA. */
export const PRIMARY_BUTTON =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 font-semibold text-slate-950 transition hover:bg-orange-400';
export const QUIET_BUTTON =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-hud-line-strong bg-hud-raised font-medium text-slate-100 transition hover:border-slate-400 hover:text-white';
export const PANEL = 'border border-hud-line bg-hud-panel shadow-panel';
export const SECTION_HEADING = 'text-xs font-semibold text-slate-300';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  /** Tooltip, when it says more than the name. */
  hint?: string;
  children: ReactNode;
}

/** Icon-only button: always named, always at least 36 x 36. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, hint, className = '', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={hint ?? label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition hover:bg-hud-raised hover:text-white ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

/** Agents without their own artwork get the bot, not the Chief of Staff hub. */
export function getAgentImage(agentName: string): RenderAsset {
  return hasCustomAgentCutout(agentName) ? getAgentRender(agentName) : BOT_RENDER;
}

export function AgentThumb({ agentName, size }: { agentName: string; size: 36 | 40 | 48 }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg border border-hud-line bg-hud-raised p-0.5"
      style={{ width: size, height: size }}
    >
      <img
        src={getAgentImage(agentName).cutoutUrl}
        alt=""
        className="max-h-full max-w-full object-contain"
      />
    </span>
  );
}

export function StatusWord({ status }: { status: TaskStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-slate-100">
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: style.dotHex }}
      />
      {style.label}
    </span>
  );
}

export const ROUND_TOOLTIP = 'Sent back for fixes. After 2 rounds, Chief of Staff asks you.';

/** "Round 1" and "Escalated", only when they apply. */
export function TaskBadges({ task }: { task: Pick<TaskNode, 'round' | 'escalated'> }) {
  return (
    <>
      {task.round > 0 && (
        <span
          title={ROUND_TOOLTIP}
          className="whitespace-nowrap rounded bg-orange-500/20 px-1.5 font-medium text-orange-200"
        >
          Round {task.round}
        </span>
      )}
      {task.escalated && (
        <span className="whitespace-nowrap rounded bg-rose-500/25 px-1.5 font-medium text-rose-200">
          Escalated
        </span>
      )}
    </>
  );
}

/** "4m ago", kept fresh, with the exact local time on hover. */
export function RelativeTime({ iso }: { iso: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <time dateTime={iso} title={formatExactTime(iso)}>
      {formatRelativeTime(iso)}
    </time>
  );
}

/** What a screen reader hears for a task: title, status, agent, round. */
export function getTaskName(task: TaskNode): string {
  return [
    task.title,
    STATUS_STYLES[task.status].label,
    shortAgentLabel(task.agentName),
    task.round > 0 ? `Round ${task.round}` : null,
    task.escalated ? 'Escalated' : null,
  ]
    .filter(Boolean)
    .join(', ');
}
