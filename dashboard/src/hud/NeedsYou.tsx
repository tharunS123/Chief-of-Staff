import { shortAgentLabel } from '../lib/palette';
import type { RunSession, TaskNode } from '../types/mission';
import { getQuestionText, getWhereToAnswer } from './missionStatus';
import { PRIMARY_BUTTON } from './ui';

/** The first thing the sidebar answers: who is waiting, for what, and where to reply. */
export function NeedsYou({
  tasks,
  source,
  onOpenDetails,
}: {
  tasks: ReadonlyArray<TaskNode>;
  source: RunSession['source'];
  onOpenDetails: (taskId: string) => void;
}) {
  if (tasks.length === 0) return null;
  return (
    <section
      aria-labelledby="needs-you-heading"
      className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3"
    >
      <h3 id="needs-you-heading" className="text-[13px] font-semibold text-amber-200">
        Needs you ({tasks.length})
      </h3>
      <ul className="mt-2 space-y-3">
        {tasks.map((task) => (
          <li key={task.id}>
            <p className="text-xs text-slate-300">
              <span className="font-semibold text-slate-100">{shortAgentLabel(task.agentName)}</span>
              {' · '}
              {task.title}
            </p>
            <p
              title={getQuestionText(task)}
              className="mt-1 line-clamp-4 text-[13px] font-medium leading-snug text-amber-50"
            >
              {getQuestionText(task)}
            </p>
            <button
              type="button"
              data-focus-id={`needs:${task.id}`}
              aria-label={`Open details: ${task.title}`}
              onClick={() => onOpenDetails(task.id)}
              className={`${PRIMARY_BUTTON} mt-2 h-8 px-3 text-xs`}
            >
              Open details
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-300">{getWhereToAnswer(source)}</p>
    </section>
  );
}
