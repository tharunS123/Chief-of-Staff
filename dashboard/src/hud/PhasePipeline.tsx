import { WORKFLOW_PHASES } from '../lib/palette';
import type { WorkflowPhase } from '../types/mission';

/** Null while there is nothing to show: seven empty bars and a dash. */
export function PhasePipeline({ currentPhase }: { currentPhase: WorkflowPhase | null }) {
  const activeIndex = WORKFLOW_PHASES.findIndex((phase) => phase.id === currentPhase);
  const active = WORKFLOW_PHASES[activeIndex];

  return (
    <section aria-label="Phase">
      <p className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-slate-100">{active?.label ?? '–'}</span>
        {active && (
          <span className="tabular-nums text-slate-400">
            Step {activeIndex + 1} of {WORKFLOW_PHASES.length}
          </span>
        )}
      </p>
      <div aria-hidden="true" className="mt-1.5 grid grid-cols-7 gap-1">
        {WORKFLOW_PHASES.map((phase, index) => (
          <span
            key={phase.id}
            className={`h-1.5 rounded-full ${
              index === activeIndex
                ? 'bg-orange-500'
                : index < activeIndex
                  ? 'bg-emerald-500/70'
                  : 'bg-slate-500/30'
            }`}
          />
        ))}
      </div>
    </section>
  );
}
