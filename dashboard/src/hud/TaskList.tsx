import { useEffect, useState, type ReactNode } from 'react';
import { needsYou, shortAgentLabel } from '../lib/palette';
import type { TaskNode } from '../types/mission';
import { AgentThumb, getTaskName, QUIET_BUTTON, SECTION_HEADING, StatusWord, TaskBadges } from './ui';

export type TaskListState =
  | 'loading'
  | 'unavailable'
  | 'no-sessions'
  | 'no-tasks-live'
  | 'no-tasks-demo'
  | 'ready';

const STILL_LOADING_MS = 5_000;

interface TaskListProps {
  state: TaskListState;
  tasks: ReadonlyArray<TaskNode>;
  selectedTaskId: string | null;
  showArchived: boolean;
  onToggleArchived: () => void;
  onSelect: (taskId: string) => void;
  onOpenDetails: (taskId: string) => void;
  onOpenDemo: () => void;
}

export function TaskList({
  state,
  tasks,
  selectedTaskId,
  showArchived,
  onToggleArchived,
  onSelect,
  onOpenDetails,
  onOpenDemo,
}: TaskListProps) {
  const visible = tasks.filter((task) => showArchived || !task.archived);
  const archivedCount = tasks.filter((task) => task.archived).length;

  return (
    <section aria-labelledby="tasks-heading">
      <div className="flex min-h-7 items-center justify-between">
        <h3 id="tasks-heading" tabIndex={-1} data-focus-id="tasks-heading" className={SECTION_HEADING}>
          {state === 'ready' ? `Tasks (${visible.length})` : 'Tasks'}
        </h3>
        {archivedCount > 0 && (
          <button
            type="button"
            onClick={onToggleArchived}
            className="h-7 rounded px-1 text-xs font-medium text-orange-300 transition hover:text-orange-200"
          >
            {showArchived ? 'Hide archived' : `Show ${archivedCount} archived`}
          </button>
        )}
      </div>

      {state === 'ready' && visible.length > 0 ? (
        <>
          <ul className="mt-1 space-y-1.5">
            {visible.map((task) => (
              <li key={task.id}>
                <TaskRow
                  task={task}
                  isSelected={task.id === selectedTaskId}
                  onSelect={onSelect}
                  onOpenDetails={onOpenDetails}
                />
              </li>
            ))}
          </ul>
          <p hidden id="task-row-hint">
            Press again to open details
          </p>
        </>
      ) : (
        <EmptyState state={state} onOpenDemo={onOpenDemo} />
      )}
    </section>
  );
}

function TaskRow({
  task,
  isSelected,
  onSelect,
  onOpenDetails,
}: {
  task: TaskNode;
  isSelected: boolean;
  onSelect: (taskId: string) => void;
  onOpenDetails: (taskId: string) => void;
}) {
  const isWaiting = needsYou(task);
  const tint = isWaiting
    ? 'border-amber-400/40 border-l-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
    : 'border-hud-line border-l-transparent bg-hud-raised/60 hover:bg-hud-raised';

  return (
    <button
      type="button"
      data-focus-id={`row:${task.id}`}
      aria-label={getTaskName(task)}
      aria-current={isSelected ? 'true' : undefined}
      aria-describedby={isSelected ? 'task-row-hint' : undefined}
      title={isSelected ? 'Press again to open details' : undefined}
      onClick={() => (isSelected ? onOpenDetails(task.id) : onSelect(task.id))}
      className={`flex w-full items-center gap-2.5 rounded-lg border border-l-4 py-2 pl-2 pr-2.5 text-left transition ${tint} ${
        isSelected ? 'ring-2 ring-inset ring-orange-500' : ''
      }`}
    >
      <AgentThumb agentName={task.agentName} size={36} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[13px] font-medium leading-[18px] text-slate-100">
          {task.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-slate-300">
          <StatusWord status={task.status} />
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{shortAgentLabel(task.agentName)}</span>
          <TaskBadges task={task} />
          {task.archived && <span className="text-slate-400">Archived</span>}
        </span>
      </span>
    </button>
  );
}

function EmptyState({ state, onOpenDemo }: { state: TaskListState; onOpenDemo: () => void }) {
  if (state === 'loading') return <LoadingRows />;

  const text: Record<Exclude<TaskListState, 'loading' | 'no-sessions'>, ReactNode> = {
    unavailable: "Tasks can't be shown yet. See the message at the top of the screen.",
    'no-tasks-live': (
      <>
        <strong className="block font-semibold text-slate-100">No tasks in this session.</strong>
        Tasks appear once Chief of Staff has a plan. Type <Command /> in that session to start one, or
        choose another session above.
      </>
    ),
    'no-tasks-demo': (
      <>
        <strong className="block font-semibold text-slate-100">No tasks yet.</strong>
        Tasks appear once Chief of Staff has a plan. Press Play to continue.
      </>
    ),
    ready: 'All tasks are archived.',
  };

  return (
    <div className="mt-1 rounded-lg border border-dashed border-hud-line-strong p-3 text-xs leading-relaxed text-slate-300">
      {state === 'no-sessions' ? (
        <>
          <strong className="font-semibold text-slate-100">Nothing to watch yet.</strong>
          <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>Open Claude Code or Antigravity in your project.</li>
            <li>
              Type <Command /> and describe the job.
            </li>
            <li>Tasks appear here as soon as there is a plan.</li>
          </ol>
          <button type="button" onClick={onOpenDemo} className={`${QUIET_BUTTON} mt-3 h-8 px-3 text-xs`}>
            Open Demo Replay
          </button>
        </>
      ) : (
        text[state]
      )}
    </div>
  );
}

function Command() {
  return (
    <code className="rounded bg-hud-sunken px-1 font-mono text-[11px] text-slate-100">
      /chief-of-staff
    </code>
  );
}

function LoadingRows() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsSlow(true), STILL_LOADING_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="mt-1">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="space-y-1.5">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="h-[54px] animate-pulse rounded-lg border border-hud-line bg-hud-raised/60"
          />
        ))}
      </div>
      {isSlow && (
        <p className="mt-2 text-xs text-slate-300">
          Still loading. Long sessions can take a while to read.
        </p>
      )}
    </div>
  );
}
