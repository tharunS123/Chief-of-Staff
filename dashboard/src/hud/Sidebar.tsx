import { useRef, type ReactNode } from 'react';
import { AlertTriangle, FolderGit2, GitBranch, PanelRightClose, PlaySquare, Radio, X } from 'lucide-react';
import { computeTaskCounts, needsYou } from '../lib/palette';
import type { MissionStore } from '../lib/useMissionStore';
import type { JobSize, MissionControlSnapshot, RunSession } from '../types/mission';
import { trapTab } from './keyboard';
import type { Breakpoint } from './layout';
import { NeedsYou } from './NeedsYou';
import { PhasePipeline } from './PhasePipeline';
import { ReplayControls } from './ReplayControls';
import { SessionPicker } from './SessionPicker';
import { TaskInspector } from './TaskInspector';
import { TaskList, type TaskListState } from './TaskList';
import { IconButton, PANEL, SECTION_HEADING } from './ui';

interface SidebarProps {
  store: MissionStore;
  breakpoint: Breakpoint;
  /** Too short for its own scrolling middle: the three regions scroll as one. */
  isShort: boolean;
  /** The connection banner, when the phone sheet would otherwise cover it. */
  banner?: ReactNode;
  isSessionListOpen: boolean;
  onSessionListOpenChange: (isOpen: boolean) => void;
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
  onOpenDetails: (taskId: string, openerId: string) => void;
}

const SCENARIO_NAMES: Record<string, string> = {
  'demo-full-build': 'Full build, 5 tasks',
  'demo-onboarding': 'Onboarding, 2 tasks',
};

const JOB_SIZES: Record<JobSize, string> = {
  question: 'Quick question',
  small: 'Small job',
  medium: 'Medium job',
  large: 'Large job',
};

const POSITION: Record<Breakpoint, string> = {
  wide: 'bottom-4 right-4 top-4 w-[360px] rounded-xl',
  medium: 'bottom-4 right-4 top-[76px] w-[360px] rounded-xl',
  phone: 'inset-x-0 bottom-0 top-14 rounded-t-xl',
};

export function Sidebar({
  store,
  breakpoint,
  isShort,
  banner,
  isSessionListOpen,
  onSessionListOpenChange,
  onClose,
  onSelectTask,
  onOpenDetails,
}: SidebarProps) {
  const rootRef = useRef<HTMLElement>(null);
  const { snapshot, mode, hasData } = store;
  const { session } = snapshot;
  const isPhone = breakpoint === 'phone';
  const listState = getTaskListState(store);
  const details = store.inspectorOpen ? store.selectedTask : null;

  const middle = details ? (
    <TaskInspector
      key={details.id}
      task={details}
      session={session}
      recentEvents={snapshot.recentEvents}
      onClose={store.closeInspector}
    />
  ) : (
    <div className="space-y-4 p-3.5">
      <NeedsYou
        tasks={snapshot.tasks.filter(needsYou)}
        source={session.source}
        onOpenDetails={(taskId) => onOpenDetails(taskId, `needs:${taskId}`)}
      />
      <TaskList
        state={listState}
        tasks={snapshot.tasks}
        selectedTaskId={store.selectedTaskId}
        showArchived={store.showArchived}
        onToggleArchived={store.toggleShowArchived}
        onSelect={onSelectTask}
        onOpenDetails={(taskId) => onOpenDetails(taskId, `row:${taskId}`)}
        onOpenDemo={() => store.setMode('demo')}
      />
      <Request session={session} />
      <Notices warnings={snapshot.warnings} />
    </div>
  );

  return (
    <aside
      ref={rootRef}
      aria-label="Colony status"
      {...(isPhone ? { role: 'dialog', 'aria-modal': true } : {})}
      onKeyDown={isPhone ? (event) => rootRef.current && trapTab(event, rootRef.current) : undefined}
      className={`fixed z-30 overflow-hidden ${PANEL} ${POSITION[breakpoint]}`}
    >
      <div className={isShort ? 'colony-scroll h-full overflow-y-auto' : 'flex h-full flex-col'}>
        <div className="relative z-10 shrink-0 space-y-3 border-b border-hud-line p-3.5">
          <div className="-my-1 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Colony status</h2>
            <IconButton
              label={isPhone ? 'Close tasks' : 'Hide sidebar'}
              data-focus-id="sidebar-close"
              onClick={onClose}
              className="-mr-1.5"
            >
              {isPhone ? (
                <X aria-hidden="true" className="h-4 w-4" />
              ) : (
                <PanelRightClose aria-hidden="true" className="h-4 w-4" />
              )}
            </IconButton>
          </div>
          {banner}
          <Counters tasks={hasData ? snapshot.tasks : null} />
          <ModeSwitch mode={mode} onChange={store.setMode} />
          {mode === 'demo' ? (
            <ScenarioPicker store={store} />
          ) : (
            <>
              <SessionPicker
                sessions={store.sessions}
                selectedSessionId={store.selectedSessionId}
                status={store.sessionsStatus}
                emptyText={getEmptyPickerText(store)}
                isOpen={isSessionListOpen}
                onOpenChange={onSessionListOpenChange}
                onChoose={(sessionId) => {
                  const isCurrent = sessionId === store.selectedSessionId;
                  if (!isCurrent || store.connectionState !== 'live') store.selectSession(sessionId);
                }}
                onRefresh={() => void store.refreshSessions()}
              />
              {hasData && <ProjectAndBranch session={session} />}
            </>
          )}
        </div>

        <div className={isShort ? '' : 'colony-scroll min-h-0 flex-1 overflow-y-auto'}>{middle}</div>

        {!details && (
          <div className="shrink-0 space-y-3 border-t border-hud-line p-3.5">
            <PhasePipeline
              currentPhase={hasData && listState !== 'no-sessions' ? session.phase : null}
            />
            {mode === 'demo' && <DemoReplayControls store={store} />}
          </div>
        )}
      </div>
    </aside>
  );
}

function getTaskListState(store: MissionStore): TaskListState {
  if (!store.hasData) return store.connectionState === 'loading' ? 'loading' : 'unavailable';
  if (store.snapshot.tasks.length > 0) return 'ready';
  if (store.mode === 'demo') return 'no-tasks-demo';
  const sources = store.watcherHealth?.sources;
  const hasNoLogs = sources?.claude === 'missing' && sources.antigravity === 'missing';
  return store.sessions.length === 0 || hasNoLogs ? 'no-sessions' : 'no-tasks-live';
}

function getEmptyPickerText({ hasData, connectionState }: MissionStore): string {
  if (hasData) return 'No sessions yet';
  return connectionState === 'loading' ? 'Loading…' : 'No data';
}

/** Null means there is nothing to count yet, which is not the same as zero. */
function Counters({ tasks }: { tasks: MissionControlSnapshot['tasks'] | null }) {
  const counts = tasks ? computeTaskCounts(tasks) : null;
  const tiles = [
    { label: 'Blocked', value: counts?.blocked, active: 'border-amber-400/50 bg-amber-500/15 text-amber-200' },
    {
      label: 'Working',
      value: counts?.working,
      active: 'border-blue-400/40 bg-blue-500/15 text-blue-200',
      hint: 'Includes tasks being briefed or reporting back.',
    },
    { label: 'Verifying', value: counts?.verifying, active: 'border-sky-400/40 bg-sky-500/15 text-sky-200' },
    { label: 'Queued', value: counts?.queued, active: 'border-slate-400/40 bg-slate-500/15 text-slate-200' },
    {
      label: 'Done',
      value: counts?.done,
      active: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
      hint: 'Includes partly finished tasks.',
    },
  ];

  return (
    <dl className="grid grid-cols-5 gap-1.5">
      {tiles.map(({ label, value, active, hint }) => (
        <div
          key={label}
          title={hint}
          className={`flex flex-col-reverse rounded-lg border px-0.5 py-1.5 text-center ${
            value ? active : 'border-hud-line text-slate-400'
          }`}
        >
          <dt className="mt-0.5 text-[11px] font-medium leading-4">{label}</dt>
          <dd className="text-lg font-bold leading-5 tabular-nums">{value ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

function ModeSwitch({
  mode,
  onChange,
}: {
  mode: MissionStore['mode'];
  onChange: MissionStore['setMode'];
}) {
  const options = [
    { id: 'demo', label: 'Demo Replay', Icon: PlaySquare, active: 'bg-orange-500 text-slate-950' },
    { id: 'live', label: 'Live Watcher', Icon: Radio, active: 'bg-emerald-500 text-slate-950' },
  ] as const;

  return (
    <div role="group" aria-label="Data source" className="grid grid-cols-2 gap-1 rounded-lg bg-hud-sunken p-1">
      {options.map(({ id, label, Icon, active }) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          onClick={() => mode !== id && onChange(id)}
          className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
            mode === id ? active : 'text-slate-300 hover:bg-hud-raised hover:text-white'
          }`}
        >
          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

function ScenarioPicker({ store }: { store: MissionStore }) {
  // The scenario the app opens with comes first.
  const scenarios = [...store.scenarios].sort((a, b) => b.totalAgentRuns - a.totalAgentRuns);
  return (
    <div>
      <label htmlFor="scenario-select" className="mb-1 block text-xs font-medium text-slate-300">
        Scenario
      </label>
      <select
        id="scenario-select"
        aria-describedby="scenario-help"
        value={store.selectedScenarioId}
        onChange={(event) => store.selectScenario(event.target.value)}
        className="h-10 w-full rounded-lg border border-hud-line-strong bg-hud-sunken px-2.5 text-[13px] font-medium text-slate-100 transition hover:border-slate-400"
      >
        {scenarios.map((scenario) => (
          <option key={scenario.id} value={scenario.id}>
            {SCENARIO_NAMES[scenario.id] ?? scenario.label}
          </option>
        ))}
      </select>
      <p id="scenario-help" className="mt-1 text-[11px] leading-4 text-slate-400">
        Sample data. Switch to Live Watcher to see your own sessions.
      </p>
    </div>
  );
}

function ProjectAndBranch({ session }: { session: RunSession }) {
  const branch = session.git.branch ?? 'No Git branch';
  return (
    <div className="space-y-1 text-xs">
      {session.repoName && (
        <p title={session.repoPathRedacted || session.repoName} className="flex gap-2 text-slate-100">
          <FolderGit2 aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="sr-only">Project:</span>
          <span className="line-clamp-2 min-w-0 break-words font-medium">{session.repoName}</span>
        </p>
      )}
      <p title={branch} className="flex gap-2 text-slate-300">
        <GitBranch aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="sr-only">Branch:</span>
        <span className="line-clamp-2 min-w-0 break-all font-mono text-[11px] leading-4">{branch}</span>
      </p>
    </div>
  );
}

function Request({ session }: { session: RunSession }) {
  // The watcher strips the command from real requests; the sample ones still start with it.
  const text = session.prompt.replace(/^\/chief-of-staff\s+/, '').trim();
  if (text === '') return null;
  return (
    <section>
      <h3 className={SECTION_HEADING}>Request · {JOB_SIZES[session.jobSize]}</h3>
      <p title={text} className="mt-1.5 line-clamp-6 break-words text-xs leading-relaxed text-slate-300">
        {text}
      </p>
    </section>
  );
}

function Notices({ warnings }: { warnings: ReadonlyArray<string> }) {
  const latest = warnings[warnings.length - 1];
  if (!latest) return null;
  return (
    <p className="flex gap-2 text-xs leading-relaxed text-slate-300">
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
      <span className="min-w-0 break-words">
        <strong className="font-semibold text-slate-100">
          {warnings.length === 1 ? '1 notice.' : `${warnings.length} notices.`}
        </strong>{' '}
        Latest: {latest}
      </span>
    </p>
  );
}

function DemoReplayControls({ store }: { store: MissionStore }) {
  const frame = store.activeScenario.frames[store.frameIndex]!;
  return (
    <ReplayControls
      isPlaying={store.isPlaying}
      speed={store.replaySpeed}
      frameIndex={store.frameIndex}
      frameCount={store.frameCount}
      frameLabel={frame.label}
      frameCaption={frame.caption}
      onTogglePlay={store.togglePlay}
      onSetSpeed={store.setReplaySpeed}
      onRestart={store.restartReplay}
      onScrub={store.setFrameIndex}
    />
  );
}
