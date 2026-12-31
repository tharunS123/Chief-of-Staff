import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  FileCode2,
  HelpCircle,
  MessageSquare,
  X,
  XCircle,
} from 'lucide-react';
import { ESCALATION_RULE_EXAMPLE } from '../demo/scenarios';
import {
  formatElapsedMs,
  getAgentAccentHex,
  getShortClockTime,
  shortAgentLabel,
  STATUS_STYLES,
} from '../lib/palette';
import { BOT_RENDER, getAgentRender } from '../lib/renders';
import type { AgentSpec, MissionEvent, RunSession, TaskNode } from '../types/mission';

interface TaskInspectorProps {
  task: TaskNode;
  agent: AgentSpec | null;
  session: RunSession;
  recentEvents: ReadonlyArray<MissionEvent>;
  onClose: () => void;
}

export function TaskInspector({
  task,
  agent,
  session,
  recentEvents,
  onClose,
}: TaskInspectorProps) {
  const accentHex = agent ? getAgentAccentHex(agent) : '#94A3B8';
  const style = STATUS_STYLES[task.status];
  const renderAsset = getAgentRender(task.agentName);
  const taskEvents = recentEvents.filter((e) => e.taskId === task.id || e.kind === 'phase_changed').slice(-8);

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`Inspector for ${task.title}`}
      className="pointer-events-auto fixed bottom-4 left-4 top-20 z-30 flex w-[420px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#101620]/94 shadow-glass backdrop-blur-xl"
    >
      {/* Hero Render Header */}
      <div className="relative h-36 w-full shrink-0 overflow-hidden border-b border-white/10 bg-[#181e28]">
        <img
          src={renderAsset.src}
          alt={renderAsset.alt}
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101620] via-[#101620]/55 to-transparent" />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector drawer"
          className="absolute right-3 top-3 rounded-lg border border-white/15 bg-[#0d1117]/75 p-1.5 text-slate-200 backdrop-blur-md transition hover:bg-white/15 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border bg-[#0d1117]/75 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md"
            style={{ borderColor: `${accentHex}88` }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accentHex }} />
            {shortAgentLabel(task.agentName)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#0d1117]/75 py-0.5 pl-0.5 pr-2 text-[10px] text-slate-200 backdrop-blur-md">
            <img
              src={BOT_RENDER.src}
              alt=""
              aria-hidden="true"
              className="h-4 w-4 rounded-full object-cover"
            />
            <span className="font-mono">{task.agentId}</span>
          </span>
        </div>

        <div className="absolute inset-x-4 bottom-3">
          <h2 className="text-sm font-semibold leading-snug text-white drop-shadow">
            {task.title}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm ${style.pillClass}`}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: style.dotHex }} />
              {style.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#0d1117]/65 px-2 py-0.5 font-mono text-[10px] text-slate-200 backdrop-blur-sm">
              <Clock className="h-2.5 w-2.5" />
              {formatElapsedMs(task.elapsedMs)}
            </span>
            <span className="rounded-full border border-white/15 bg-[#0d1117]/65 px-2 py-0.5 font-mono text-[10px] text-slate-200 backdrop-blur-sm">
              round {task.round}/2
            </span>
            {task.escalated && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/50 bg-rose-500/25 px-2 py-0.5 text-[10px] font-semibold text-rose-100 backdrop-blur-sm">
                <AlertTriangle className="h-2.5 w-2.5" />
                Escalated
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="colony-scroll flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        {/* Blocked Question Callout */}
        {task.status === 'blocked' && task.blockedQuestion && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <HelpCircle className="h-3.5 w-3.5" />
              Active Blocker (QUESTIONS)
            </div>
            <p className="mt-1.5 leading-relaxed text-amber-100">{task.blockedQuestion}</p>
          </div>
        )}

        {/* Escalation policy indicator */}
        {(task.round > 0 || task.escalated) && (
          <div className="rounded-xl border border-orange-400/30 bg-orange-500/10 p-3 text-[11px] text-orange-100">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-orange-200">Send-Back Round {task.round} / 2</span>
              <span className="font-mono text-[10px] text-orange-300">
                same agentId: {task.agentId}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-orange-100/80">
              {ESCALATION_RULE_EXAMPLE.reason}
            </p>
          </div>
        )}

        {/* Structured Brief */}
        <section className="space-y-3">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Structured Brief
          </h3>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-purple-300">
              GOAL
            </div>
            <p className="mt-1 leading-relaxed text-slate-200">{task.brief.goal}</p>
          </div>

          {task.brief.context.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                CONTEXT
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                {task.brief.context.map((item, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {task.brief.create.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                CREATE
              </div>
              <ul className="mt-1.5 space-y-1">
                {task.brief.create.map((path) => (
                  <li
                    key={path}
                    className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-200"
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate">{path}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* DONE WHEN Checklist */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                DONE WHEN
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {task.brief.doneWhen.filter((c) => c.state === 'pass').length}/
                {task.brief.doneWhen.length} pass
              </span>
            </div>
            {task.brief.doneWhen.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-slate-400">No explicit checklist items parsed.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {task.brief.doneWhen.map((check) => (
                  <li key={check.id} className="flex items-start gap-2">
                    {check.state === 'pass' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : check.state === 'fail' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    ) : (
                      <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`leading-snug ${
                          check.state === 'fail' ? 'text-rose-200' : 'text-slate-200'
                        }`}
                      >
                        {check.label}
                      </p>
                      {check.evidence && (
                        <p className="mt-0.5 text-[11px] text-slate-400">{check.evidence}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                CONSTRAINTS
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-300">
                {task.brief.constraints.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
            <div className="border-t border-white/10 pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                IF BLOCKED
              </div>
              <p className="mt-1 text-slate-300">{task.brief.ifBlocked}</p>
            </div>
          </div>
        </section>

        {/* REPORT BACK */}
        <section className="space-y-2.5">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Report Back
          </h3>
          {!task.reportBack ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-3 text-[11px] text-slate-400">
              Awaiting specialist <code className="font-mono text-slate-300">REPORT BACK</code>.
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-white/12 bg-white/[0.04] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  STATUS
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    task.reportBack.status === 'done'
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                      : task.reportBack.status === 'blocked'
                        ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                        : 'border-yellow-400/40 bg-yellow-500/20 text-yellow-200'
                  }`}
                >
                  {task.reportBack.status}
                </span>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  CREATED / CHANGED
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-cyan-200">
                  {task.reportBack.createdOrChanged.length > 0
                    ? task.reportBack.createdOrChanged.join(', ')
                    : 'None'}
                </p>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  HOW TO VERIFY
                </div>
                <p className="mt-0.5 leading-relaxed text-slate-200">
                  {task.reportBack.howToVerify}
                </p>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  ASSUMPTIONS
                </div>
                <p className="mt-0.5 text-slate-300">
                  {task.reportBack.assumptions.length > 0
                    ? task.reportBack.assumptions.join(' · ')
                    : 'None'}
                </p>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  QUESTIONS
                </div>
                <p className="mt-0.5 text-slate-300">
                  {task.reportBack.questions.length > 0
                    ? task.reportBack.questions.join(' · ')
                    : 'None'}
                </p>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  PROPOSED DELETIONS
                </div>
                <p className="mt-0.5 text-slate-300">
                  {task.reportBack.proposedDeletions.length > 0
                    ? task.reportBack.proposedDeletions.join(', ')
                    : 'None'}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Clarifying Q&A */}
        {session.clarifyingQuestions.length > 0 && (
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <MessageSquare className="h-3 w-3" />
              Clarifying Q&A
            </h3>
            <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              {session.clarifyingQuestions.map((q, idx) => (
                <div key={idx} className="space-y-0.5 border-b border-white/5 pb-2 last:border-b-0 last:pb-0">
                  <p className="text-[11px] font-medium text-slate-200">Q{idx + 1}: {q}</p>
                  {session.clarifyingAnswers[idx] && (
                    <p className="text-[11px] text-emerald-200/90">
                      A: {session.clarifyingAnswers[idx]}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Recent Event Log */}
        {taskEvents.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              Event Trace
            </h3>
            <ul className="space-y-1.5 rounded-xl border border-white/10 bg-[#0d1117]/70 p-2.5">
              {taskEvents.map((ev) => (
                <li key={ev.seq} className="flex items-start gap-2 text-[11px]">
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    {getShortClockTime(ev.timestamp)}
                  </span>
                  <span className="leading-snug text-slate-300">{ev.summary}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
