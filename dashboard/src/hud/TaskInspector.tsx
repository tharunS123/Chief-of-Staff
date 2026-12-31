import type { ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, Circle, CircleDot, XCircle } from 'lucide-react';
import {
  formatElapsedMs,
  formatExactTime,
  getShortClockTime,
  isRealQuestion,
  needsYou,
  shortAgentLabel,
} from '../lib/palette';
import type {
  BriefSpec,
  DoneWhenCheck,
  MissionEvent,
  ReportBack,
  RunSession,
  TaskNode,
} from '../types/mission';
import { getQuestionText, getWhereToAnswer } from './missionStatus';
import {
  AgentThumb,
  QUIET_BUTTON,
  RelativeTime,
  ROUND_TOOLTIP,
  SECTION_HEADING,
  StatusWord,
  TaskBadges,
} from './ui';

interface TaskInspectorProps {
  task: TaskNode;
  session: RunSession;
  recentEvents: ReadonlyArray<MissionEvent>;
  onClose: () => void;
}

/** Details of one task. Takes the place of the sidebar's task list while open. */
export function TaskInspector({ task, session, recentEvents, onClose }: TaskInspectorProps) {
  const agentLabel = shortAgentLabel(task.agentName);
  const events = recentEvents
    .filter((event) => event.taskId === task.id || event.kind === 'phase_changed')
    .slice(-8);
  const failedChecks = task.brief.doneWhen.filter((check) => check.state === 'fail');

  return (
    <section aria-labelledby="details-heading" className="space-y-4 p-3.5 text-[13px] text-slate-200">
      <button type="button" onClick={onClose} className={`${QUIET_BUTTON} h-8 px-3 text-xs`}>
        <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
        Back to tasks
      </button>

      <div className="flex gap-3">
        <AgentThumb agentName={task.agentName} size={48} />
        <div className="min-w-0">
          <h3
            id="details-heading"
            tabIndex={-1}
            data-focus-id="details-heading"
            className="text-sm font-semibold leading-snug text-white"
          >
            {task.title}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-300">
            <StatusWord status={task.status} />
            <span aria-hidden="true">·</span>
            {agentLabel}
            {task.elapsedMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatElapsedMs(task.elapsedMs)}</span>
              </>
            )}
            <TaskBadges task={task} />
          </p>
        </div>
      </div>

      {needsYou(task) && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3">
          <h4 className="text-xs font-semibold text-amber-200">Why {agentLabel} needs you</h4>
          <p className="mt-1 break-words font-medium leading-relaxed text-amber-50">
            {getQuestionText(task)}
          </p>
          <p className="mt-2 text-xs text-slate-300">{getWhereToAnswer(session.source)}</p>
        </div>
      )}

      {task.round > 0 && (
        <div className="rounded-xl border border-orange-400/40 bg-orange-500/10 p-3">
          <h4 className="text-xs font-semibold text-orange-200">
            Sent back: round {task.round}
            {/* Follow-ups can take a live task past the usual limit. */}
            {task.round <= 2 && ' of 2'}
          </h4>
          {failedChecks.map((check) => (
            <p key={check.id} className="mt-1 break-words leading-relaxed">
              {check.evidence || check.label}
            </p>
          ))}
          <p className="mt-1 text-xs text-slate-300">{ROUND_TOOLTIP}</p>
        </div>
      )}

      <Brief brief={task.brief} isWatched={session.source !== 'demo'} />
      <Report report={task.reportBack} agentLabel={agentLabel} />
      <Clarifications session={session} />

      {events.length > 0 && (
        <Block title="Recent activity">
          <ul className="space-y-1.5">
            {events.map((event) => (
              <li key={event.seq} className="flex gap-2">
                <time
                  dateTime={event.timestamp}
                  title={formatExactTime(event.timestamp)}
                  className="shrink-0 pt-px font-mono text-[11px] text-slate-400"
                >
                  {getShortClockTime(event.timestamp)}
                </time>
                <span className="min-w-0 break-words leading-snug">{event.summary}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <p className="text-xs text-slate-400">
        Agent ID <span className="break-all font-mono text-slate-300">{task.agentId}</span>
        {session.source !== 'demo' && (
          <>
            {' · '}Last update <RelativeTime iso={task.updatedAt} />
          </>
        )}
      </p>
    </section>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className={SECTION_HEADING}>{title}</h4>
      <div className="mt-1.5 space-y-3 rounded-xl border border-hud-line bg-hud-sunken p-3">
        {children}
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <h5 className="text-xs font-medium text-slate-400">{label}</h5>
      <div className="mt-0.5 break-words leading-relaxed">{children}</div>
    </div>
  );
}

/** Lists are left out when empty, including the "None" agents write to fill a section. */
function ListField({
  label,
  items,
  isPaths = false,
}: {
  label: string;
  items: ReadonlyArray<string>;
  isPaths?: boolean;
}) {
  const real = items.filter(isRealQuestion);
  if (real.length === 0) return null;
  return (
    <Field label={label}>
      <ul className={isPaths ? 'space-y-1 font-mono text-xs text-cyan-200' : 'list-disc space-y-1 pl-4'}>
        {real.map((item, index) => (
          <li key={index} className={isPaths ? 'break-all' : undefined}>
            {item}
          </li>
        ))}
      </ul>
    </Field>
  );
}

/** The watcher only reads logs, so a check that passed in Live is the agent's word for it. */
function Brief({ brief, isWatched }: { brief: BriefSpec; isWatched: boolean }) {
  const checks = brief.doneWhen;
  const passed = checks.filter((check) => check.state === 'pass').length;
  const count = `${passed} of ${checks.length}${isWatched ? ' reported done' : ''}`;
  const firstEvidence = checks[0]?.evidence;
  const sharedEvidence =
    checks.length > 1 && checks.every((check) => check.evidence === firstEvidence)
      ? firstEvidence
      : undefined;
  return (
    <Block title="Brief">
      {brief.goal && <Field label="Goal">{brief.goal}</Field>}
      <ListField label="Context" items={brief.context} />
      <ListField label="Files to create" items={brief.create} isPaths />
      <Field label={checks.length > 0 ? `Done when (${count})` : 'Done when'}>
        {checks.length === 0 ? (
          <p className="text-slate-300">This brief has no checklist.</p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {checks.map((check) => (
                <Check
                  key={check.id}
                  check={check}
                  look={isWatched && check.state === 'pass' ? REPORTED_LOOK : CHECK_LOOKS[check.state]}
                  evidence={sharedEvidence ? undefined : check.evidence}
                />
              ))}
            </ul>
            {sharedEvidence && <p className="mt-1.5 text-xs text-slate-400">{sharedEvidence}</p>}
          </>
        )}
      </Field>
      <ListField label="Constraints" items={brief.constraints} />
      {brief.ifBlocked && <Field label="If blocked">{brief.ifBlocked}</Field>}
    </Block>
  );
}

interface CheckLook {
  Icon: typeof Circle;
  name: string;
  color: string;
}

const CHECK_LOOKS: Record<DoneWhenCheck['state'], CheckLook> = {
  pass: { Icon: CheckCircle2, name: 'Passed', color: 'text-emerald-400' },
  fail: { Icon: XCircle, name: 'Failed', color: 'text-rose-400' },
  pending: { Icon: Circle, name: 'Not checked yet', color: 'text-slate-400' },
};
const REPORTED_LOOK: CheckLook = { Icon: CircleDot, name: 'Reported done', color: 'text-slate-300' };

function Check({
  check,
  look: { Icon, name, color },
  evidence,
}: {
  check: DoneWhenCheck;
  look: CheckLook;
  evidence: string | undefined;
}) {
  return (
    <li className="flex items-start gap-2">
      <Icon role="img" aria-label={name} className={`mt-1 h-3.5 w-3.5 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className="leading-snug">{check.label}</p>
        {evidence && <p className="mt-0.5 text-xs text-slate-400">{evidence}</p>}
      </div>
    </li>
  );
}

const REPORT_STATUS: Record<ReportBack['status'], string> = {
  done: 'Done',
  partial: 'Partial',
  blocked: 'Blocked',
};

function Report({ report, agentLabel }: { report: ReportBack | null; agentLabel: string }) {
  return (
    <Block title="Report">
      {report === null ? (
        <p className="text-slate-300">No report yet. It appears when {agentLabel} finishes.</p>
      ) : (
        <>
          <Field label="Status">{REPORT_STATUS[report.status]}</Field>
          <ListField label="Created or changed" items={report.createdOrChanged} isPaths />
          {report.howToVerify && <Field label="How to verify">{report.howToVerify}</Field>}
          <ListField label="Assumptions" items={report.assumptions} />
          <ListField label="Questions" items={report.questions} />
          <ListField label="Proposed deletions" items={report.proposedDeletions} isPaths />
        </>
      )}
    </Block>
  );
}

function Clarifications({ session }: { session: RunSession }) {
  if (session.clarifyingQuestions.length === 0) return null;
  return (
    <Block title="Questions answered up front">
      <dl className="space-y-2">
        {session.clarifyingQuestions.map((question, index) => (
          <div key={index}>
            <dt className="font-medium text-slate-100">{question}</dt>
            {session.clarifyingAnswers[index] && (
              <dd className="mt-0.5 text-slate-300">{session.clarifyingAnswers[index]}</dd>
            )}
          </div>
        ))}
      </dl>
    </Block>
  );
}
