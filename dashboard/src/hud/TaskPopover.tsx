import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import {
  formatElapsedMs,
  isFinished,
  needsYou,
  shortAgentLabel,
  STATUS_STYLES,
} from '../lib/palette';
import type { AgentSpec, ModeSource, TaskNode } from '../types/mission';
import { getQuestionText } from './missionStatus';
import {
  AgentThumb,
  IconButton,
  PANEL,
  PRIMARY_BUTTON,
  QUIET_BUTTON,
  RelativeTime,
  StatusWord,
  TaskBadges,
} from './ui';

interface TaskPopoverProps {
  task: TaskNode;
  mode: ModeSource;
  /** One wide strip, or stacked when space is tight. */
  isWide?: boolean;
  onOpenDetails: () => void;
  onShowInColony: () => void;
  onToggleArchive: () => void;
  onClose: () => void;
}

/** The selected task's card, in the bottom left corner. */
export function TaskPopover({
  task,
  mode,
  isWide = false,
  onOpenDetails,
  onShowInColony,
  onToggleArchive,
  onClose,
}: TaskPopoverProps) {
  return (
    <CardFrame label={`Selected task: ${task.title}`} isWide={isWide}>
      <div className="flex items-center gap-3">
        <AgentThumb agentName={task.agentName} size={40} />
        <div className="min-w-0 flex-1">
          <h2 title={task.title} className="truncate text-sm font-semibold text-white">
            {task.title}
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-slate-300">
            <StatusWord status={task.status} />
            <span aria-hidden="true">·</span>
            <span className="truncate">{shortAgentLabel(task.agentName)}</span>
            {task.elapsedMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatElapsedMs(task.elapsedMs)}</span>
              </>
            )}
            <TaskBadges task={task} />
          </p>
        </div>
        <IconButton label="Close task card" onClick={onClose} className="self-start">
          <X aria-hidden="true" className="h-4 w-4" />
        </IconButton>
      </div>

      <div className={isWide ? 'mt-2.5 flex items-center gap-4' : 'mt-2 space-y-2.5'}>
        <div className="min-w-0 flex-1 text-xs">
          <SecondRow task={task} mode={mode} />
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            data-focus-id="card-open"
            onClick={onOpenDetails}
            className={`${PRIMARY_BUTTON} h-9 whitespace-nowrap px-3 text-xs`}
          >
            Open details
          </button>
          <button
            type="button"
            onClick={onShowInColony}
            className={`${QUIET_BUTTON} h-9 whitespace-nowrap px-3 text-xs`}
          >
            Show in colony
          </button>
          {/* A stuck task has to stay in sight, so only finished ones can be archived. */}
          {isFinished(task) && (
            <button
              type="button"
              onClick={onToggleArchive}
              className={`${QUIET_BUTTON} h-9 whitespace-nowrap px-3 text-xs`}
            >
              {task.archived ? 'Restore task' : 'Archive task'}
            </button>
          )}
        </div>
      </div>
    </CardFrame>
  );
}

function SecondRow({ task, mode }: { task: TaskNode; mode: ModeSource }) {
  if (needsYou(task)) {
    const question = getQuestionText(task);
    return (
      <p title={question} className="line-clamp-2 font-medium leading-4 text-amber-100">
        {question}
      </p>
    );
  }
  // The watcher only knows "started" and "finished", so a live percentage would be made up.
  if (mode === 'live') {
    return (
      <p className="text-slate-300">
        Last update <RelativeTime iso={task.updatedAt} />
      </p>
    );
  }
  const progress = Math.max(0, Math.min(100, task.progress));
  return (
    <>
      <p className="tabular-nums text-slate-300">Progress {progress}%</p>
      <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-500/30">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${STATUS_STYLES[task.status].barClass}`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </>
  );
}

/** Answers a click on a building whose agent has nothing to do in this session. */
export function AgentCard({
  agent,
  isWide = false,
  onClose,
}: {
  agent: AgentSpec;
  isWide?: boolean;
  onClose: () => void;
}) {
  const label = shortAgentLabel(agent.name);
  return (
    <CardFrame label={`Selected agent: ${label}`} isWide={isWide}>
      <div className="flex items-center gap-3">
        <AgentThumb agentName={agent.name} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-white">{label}</h2>
          <p className="mt-0.5 text-xs text-slate-300">No task in this session</p>
        </div>
        <IconButton label="Close agent card" onClick={onClose} className="self-start">
          <X aria-hidden="true" className="h-4 w-4" />
        </IconButton>
      </div>
      {agent.description && (
        <p title={agent.description} className="mt-2 line-clamp-2 text-xs leading-4 text-slate-300">
          {agent.description}
        </p>
      )}
    </CardFrame>
  );
}

/** Phones: full width. Otherwise stacked up to 480 px, or a strip that leaves room for the zoom control. */
function CardFrame({
  label,
  isWide,
  children,
}: {
  label: string;
  isWide: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={`w-full rounded-xl p-3 ${PANEL} ${isWide ? 'max-h-[132px]' : 'max-h-44'}`}
    >
      {children}
    </section>
  );
}
