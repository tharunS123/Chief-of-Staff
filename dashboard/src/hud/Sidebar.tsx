import { useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  GitBranch,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  PlaySquare,
  Radio,
} from 'lucide-react';
import { getAgentAccentHex, shortAgentLabel, STATUS_STYLES } from '../lib/palette';
import { CHIEF_OF_STAFF_RENDER, getAgentRender } from '../lib/renders';
import type { MissionStore } from '../lib/useMissionStore';
import { PhasePipeline } from './PhasePipeline';
import { ReplayControls } from './ReplayControls';

interface SidebarProps {
  store: MissionStore;
}

export function Sidebar({ store }: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const { snapshot, mode, selectedTaskId, showArchived } = store;
  const { counts, session, agents } = snapshot;

  const visibleTasks = snapshot.tasks.filter((task) => showArchived || !task.archived);
  const archivedCount = snapshot.tasks.length - snapshot.tasks.filter((t) => !t.archived).length;

  const activeFrame = store.activeScenario.frames[store.frameIndex]!;

  if (collapsed) {
    return (
      <div className="pointer-events-auto fixed right-4 top-4 z-20">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Expand Mission Control sidebar"
          className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#121822]/85 px-3 py-2 text-xs font-medium text-slate-100 shadow-glass backdrop-blur-md transition hover:bg-[#1a2230]"
        >
          <PanelRightOpen className="h-4 w-4 text-orange-300" />
          <span>Ledger ({counts.working}/{counts.blocked}/{counts.verifying}/{counts.done})</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Mission Control sidebar"
      className="pointer-events-auto fixed bottom-4 right-4 top-4 z-20 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#101620]/84 shadow-glass backdrop-blur-md"
    >
      {/* Top Bar + Counters */}
      <div className="border-b border-white/10 p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-orange-400" />
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-200">
              Colony Status
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse Mission Control sidebar"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>

        {/* 4 live counters bound to snapshot.counts */}
        <div className="mt-3 grid grid-cols-4 gap-1.5" role="status" aria-label="Task status counters">
          <CounterTile label="Working" value={counts.working} accentClass="text-blue-300 border-blue-400/25 bg-blue-500/10" />
          <CounterTile label="Blocked" value={counts.blocked} accentClass="text-amber-300 border-amber-400/30 bg-amber-500/12" />
          <CounterTile label="Verify" value={counts.verifying} accentClass="text-sky-300 border-sky-400/25 bg-sky-500/10" />
          <CounterTile label="Done" value={counts.done} accentClass="text-emerald-300 border-emerald-400/25 bg-emerald-500/10" />
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="colony-scroll flex-1 space-y-4 overflow-y-auto p-3.5">
        {/* Mode Switch */}
        <div
          className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#0d1117]/70 p-1"
          role="tablist"
          aria-label="Data mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'demo'}
            onClick={() => store.setMode('demo')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition ${
              mode === 'demo'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <PlaySquare className="h-3.5 w-3.5" />
            Demo Replay
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'live'}
            onClick={() => store.setMode('live')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition ${
              mode === 'live'
                ? 'bg-emerald-500/90 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Live Watcher
          </button>
        </div>

        {/* Scenario / Session Selector + Repo Chip */}
        <div className="space-y-2">
          <label
            htmlFor="mission-selector"
            className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400"
          >
            {mode === 'demo' ? 'Scenario' : 'Live Session'}
          </label>

          {mode === 'demo' ? (
            <select
              id="mission-selector"
              value={store.selectedScenarioId}
              onChange={(e) => store.selectScenario(e.target.value)}
              className="w-full rounded-xl border border-white/12 bg-[#0d1117]/85 px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-white/25"
            >
              {store.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortLabel} — {s.label}
                </option>
              ))}
            </select>
          ) : (
            <select
              id="mission-selector"
              value={store.selectedSessionId ?? ''}
              onChange={(e) => store.selectSession(e.target.value)}
              disabled={store.sessions.length === 0}
              className="w-full rounded-xl border border-white/12 bg-[#0d1117]/85 px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-white/25 disabled:opacity-60"
            >
              {store.sessions.length === 0 ? (
                <option value="">No active sessions detected</option>
              ) : (
                store.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.taskCount} tasks)
                  </option>
                ))
              )}
            </select>
          )}

          {/* Redacted repo/branch chip with hub thumbnail */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-2 py-1.5 text-[10px]">
            <div className="flex min-w-0 items-center gap-2">
              <img
                src={CHIEF_OF_STAFF_RENDER.src}
                alt=""
                aria-hidden="true"
                className="h-5 w-5 shrink-0 rounded-md border border-purple-400/40 object-cover"
              />
              <span className="truncate font-mono text-slate-300" title={session.repoPathRedacted}>
                {session.repoPathRedacted}
              </span>
            </div>
            {session.git.available && session.git.branch ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-orange-200">
                <GitBranch className="h-2.5 w-2.5" />
                {session.git.branch}
              </span>
            ) : (
              <span className="shrink-0 font-mono text-slate-500">no git</span>
            )}
          </div>
        </div>

        {/* 7-Phase Pipeline Strip */}
        <PhasePipeline currentPhase={session.phase} />

        {/* Demo Replay Playback Controls */}
        {mode === 'demo' && (
          <ReplayControls
            isPlaying={store.isPlaying}
            speed={store.replaySpeed}
            frameIndex={store.frameIndex}
            frameCount={store.frameCount}
            frameLabel={activeFrame.label}
            frameCaption={activeFrame.caption}
            onTogglePlay={store.togglePlay}
            onSetSpeed={store.setReplaySpeed}
            onRestart={store.restartReplay}
            onScrub={store.setFrameIndex}
          />
        )}

        {/* Warnings */}
        {snapshot.warnings.length > 0 && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
            <div className="flex items-center gap-1.5 font-semibold text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" />
              {snapshot.warnings.length} Notice{snapshot.warnings.length === 1 ? '' : 's'}
            </div>
            <p className="mt-1 text-amber-100/80">{snapshot.warnings[snapshot.warnings.length - 1]}</p>
          </div>
        )}

        {/* THREADS / LEDGER */}
        <section aria-label="Tasks ledger" className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              Threads / Ledger ({visibleTasks.length})
            </span>
            {archivedCount > 0 && (
              <button
                type="button"
                onClick={store.toggleShowArchived}
                className="text-[10px] font-medium text-orange-300 transition hover:text-orange-200"
              >
                {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
              </button>
            )}
          </div>

          {store.isInitialLoading && mode === 'live' ? (
            <div className="space-y-2" aria-label="Loading tasks">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl border border-white/8 bg-white/[0.04]"
                />
              ))}
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-4 text-center">
              <p className="text-xs font-medium text-slate-300">No tasks in this frame yet</p>
              <p className="mt-1 text-[11px] text-slate-500">
                {mode === 'demo'
                  ? 'Advance the scrubber or press Play to watch Chief of Staff plan and delegate.'
                  : 'Waiting for Chief of Staff to create a task ledger.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {visibleTasks.map((task) => {
                const agent = agents.find((a) => a.name === task.agentName) ?? null;
                const accentHex = agent ? getAgentAccentHex(agent) : '#94A3B8';
                const statusStyle = STATUS_STYLES[task.status];
                const renderAsset = getAgentRender(task.agentName);
                const isSelected = task.id === selectedTaskId;

                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => store.selectTask(task.id, { focus: true })}
                      className={`group flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${
                        isSelected
                          ? 'border-orange-400/60 bg-orange-500/12 shadow'
                          : 'border-white/8 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]'
                      } ${task.archived ? 'opacity-60' : ''}`}
                    >
                      <div className="relative h-8 w-8 shrink-0">
                        <img
                          src={renderAsset.src}
                          alt=""
                          aria-hidden="true"
                          className="h-8 w-8 rounded-lg border object-cover"
                          style={{ borderColor: `${accentHex}66` }}
                        />
                        <span
                          className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#101620]"
                          style={{ backgroundColor: statusStyle.dotHex }}
                          title={statusStyle.label}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-slate-100 group-hover:text-white">
                            {task.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span
                            className="inline-block h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: accentHex }}
                          />
                          <span className="text-slate-400">{shortAgentLabel(task.agentName)}</span>
                          <span className="text-slate-600">·</span>
                          <span className="font-mono text-slate-400">
                            {task.deliverables.length} file{task.deliverables.length === 1 ? '' : 's'}
                          </span>
                          {task.round > 0 && (
                            <span className="rounded bg-orange-500/20 px-1 py-0 font-mono text-[9px] font-semibold text-orange-200">
                              r{task.round}
                            </span>
                          )}
                          {task.escalated && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/25 px-1 py-0 text-[9px] font-bold text-rose-200">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              ESC
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronRight
                        className={`h-3.5 w-3.5 shrink-0 transition ${
                          isSelected ? 'text-orange-300' : 'text-slate-500 group-hover:text-slate-300'
                        }`}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Prompt snippet */}
        <section className="rounded-xl border border-white/8 bg-[#0d1117]/60 p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Session Prompt · {session.jobSize} · max {session.activeAgentCount} active
          </div>
          <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-slate-300">
            {session.prompt}
          </p>
        </section>
      </div>
    </aside>
  );
}

function CounterTile({
  label,
  value,
  accentClass,
}: {
  label: string;
  value: number;
  accentClass: string;
}) {
  return (
    <div className={`rounded-xl border px-2 py-1.5 text-center ${accentClass}`}>
      <div className="font-mono text-base font-bold leading-none tabular-nums">{value}</div>
      <div className="mt-1 text-[9px] font-semibold uppercase tracking-wider opacity-85">
        {label}
      </div>
    </div>
  );
}
