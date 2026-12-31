import { WORKFLOW_PHASES } from '../lib/palette';
import type { WorkflowPhase } from '../types/mission';

interface PhasePipelineProps {
  currentPhase: WorkflowPhase;
}

export function PhasePipeline({ currentPhase }: PhasePipelineProps) {
  const activeIndex = WORKFLOW_PHASES.findIndex((p) => p.id === currentPhase);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          Workflow Phase
        </span>
        <span className="rounded-full bg-purple-500/20 px-2 py-0.5 font-mono text-[10px] font-medium text-purple-200">
          {currentPhase}
        </span>
      </div>
      <ol
        aria-label="Chief of Staff workflow phases"
        className="grid grid-cols-7 gap-1"
      >
        {WORKFLOW_PHASES.map((phase, idx) => {
          const isActive = idx === activeIndex;
          const isPast = activeIndex > idx;
          return (
            <li
              key={phase.id}
              title={phase.label}
              aria-current={isActive ? 'step' : undefined}
              className="flex flex-col items-center gap-1"
            >
              <span
                className={`h-1.5 w-full rounded-full transition-colors ${
                  isActive
                    ? phase.id === 'questions'
                      ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)]'
                      : 'bg-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.7)]'
                    : isPast
                      ? 'bg-emerald-400/75'
                      : 'bg-white/10'
                }`}
              />
              <span
                className={`truncate text-[9px] font-medium ${
                  isActive
                    ? 'text-white'
                    : isPast
                      ? 'text-emerald-200/80'
                      : 'text-slate-500'
                }`}
              >
                {phase.short}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
