import { Archive, Crosshair, ExternalLink, AlertTriangle, Clock, X } from 'lucide-react';
import {
  formatElapsedMs,
  getAgentAccentHex,
  shortAgentLabel,
  STATUS_STYLES,
} from '../lib/palette';
import { BOT_RENDER, getAgentRender } from '../lib/renders';
import type { AgentSpec, TaskNode } from '../types/mission';

interface TaskPopoverProps {
  task: TaskNode;
  agent: AgentSpec | null;
  onOpen: () => void;
  onFocus: () => void;
  onArchive: () => void;
  onClose: () => void;
}

export function TaskPopover({
  task,
  agent,
  onOpen,
  onFocus,
  onArchive,
  onClose,
}: TaskPopoverProps) {
  const accentHex = agent ? getAgentAccentHex(agent) : '#94A3B8';
  const style = STATUS_STYLES[task.status];
  const renderAsset = getAgentRender(task.agentName);

  return (
    <section
      aria-label={`Selected task ${task.title}`}
      className="pointer-events-auto w-[316px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-[#121822]/88 p-4 shadow-popover backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative h-11 w-11 shrink-0">
            <img
              src={renderAsset.src}
              alt={renderAsset.alt}
              className="h-11 w-11 rounded-xl border object-cover shadow-inner"
              style={{ borderColor: `${accentHex}88` }}
            />
            <img
              src={BOT_RENDER.src}
              alt=""
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full border border-[#121822] object-cover shadow"
            />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white" title={task.title}>
              {task.title}
            </h2>
            <p className="truncate text-[11px] text-slate-400">
              {shortAgentLabel(task.agentName)} · {task.deliverables.length}{' '}
              {task.deliverables.length === 1 ? 'file' : 'files'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close task popover"
          className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Status pill + timer + round badge */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.pillClass}`}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: style.dotHex }}
          />
          {style.label}
        </span>

        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300">
          <Clock className="h-2.5 w-2.5 text-slate-400" />
          {formatElapsedMs(task.elapsedMs)}
        </span>

        {task.round > 0 && (
          <span className="rounded-full border border-orange-400/40 bg-orange-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-orange-200">
            r{task.round}/2
          </span>
        )}

        {task.escalated && (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/45 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
            <AlertTriangle className="h-2.5 w-2.5" />
            Escalated
          </span>
        )}
      </div>

      {/* Blocked question preview */}
      {task.status === 'blocked' && task.blockedQuestion && (
        <div className="mt-2.5 rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 py-2 text-[11px] leading-snug text-amber-100">
          <span className="mr-1 font-bold uppercase tracking-wider text-amber-300">Questions:</span>
          {task.blockedQuestion}
        </div>
      )}

      {/* Progress bar */}
      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between text-[10px]">
          <span className="uppercase tracking-wider text-slate-400">Progress</span>
          <span className="font-mono font-medium text-emerald-300">{task.progress}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full transition-all duration-300 ${style.barClass}`}
            style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }}
          />
        </div>
      </div>

      {/* Actions */}
      <div className="mt-3.5 flex items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-3 py-2 text-xs font-semibold text-white shadow transition hover:bg-orange-400"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open
        </button>
        <button
          type="button"
          onClick={onFocus}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/12 hover:text-white"
        >
          <Crosshair className="h-3.5 w-3.5" />
          Focus
        </button>
        <button
          type="button"
          onClick={onArchive}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/12 hover:text-white"
          title={task.archived ? 'Unarchive task' : 'Archive task'}
        >
          <Archive className="h-3.5 w-3.5" />
          {task.archived ? 'Restore' : 'Archive'}
        </button>
      </div>
    </section>
  );
}
