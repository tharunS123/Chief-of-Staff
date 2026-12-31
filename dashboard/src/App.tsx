import { useCallback, useEffect, useState } from 'react';
import { RenderGalleryModal } from './hud/RenderGalleryModal';
import { Sidebar } from './hud/Sidebar';
import { StatusBanner } from './hud/StatusBanner';
import { TaskInspector } from './hud/TaskInspector';
import { TaskPopover } from './hud/TaskPopover';
import { TopBar, type ColonyViewMode } from './hud/TopBar';
import { useMissionStore } from './lib/useMissionStore';
import { useReducedMotion } from './lib/useReducedMotion';
import { ColonyScene } from './scene/ColonyScene';
import { DioramaColonyView } from './scene/DioramaColonyView';

export function App() {
  const store = useMissionStore();
  const reducedMotion = useReducedMotion();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ColonyViewMode>('hybrid');

  const {
    snapshot,
    selectedTask,
    selectedTaskId,
    inspectorOpen,
    mode,
    connectionState,
    focusNonce,
    isInitialLoading,
  } = store;

  const selectedAgent = selectedTask
    ? snapshot.agents.find((a) => a.name === selectedTask.agentName) ?? null
    : null;

  const handleSelectSector = useCallback(
    (agentName: string, taskId: string | null) => {
      if (taskId) {
        store.selectTask(taskId, { focus: true });
        return;
      }
      const match = snapshot.tasks.find((t) => t.agentName === agentName && !t.archived);
      if (match) {
        store.selectTask(match.id, { focus: true });
      }
    },
    [snapshot.tasks, store],
  );

  // Keyboard shortcuts: Esc closes inspector/resets selection, Space toggles replay play/pause.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        if (galleryOpen) {
          setGalleryOpen(false);
        } else if (inspectorOpen) {
          store.closeInspector();
        } else {
          store.resetView();
        }
        return;
      }

      if (event.code === 'Space' && !isTyping && !galleryOpen && mode === 'demo') {
        event.preventDefault();
        store.togglePlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [galleryOpen, inspectorOpen, mode, store]);

  const handleFocusAgentFromGallery = useCallback(
    (agentName: string) => {
      if (agentName === 'chief-of-staff') {
        store.resetView();
        return;
      }
      const match = snapshot.tasks.find((t) => t.agentName === agentName && !t.archived);
      if (match) {
        store.selectTask(match.id, { focus: true });
      }
    },
    [snapshot.tasks, store],
  );

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0D1117]">
      {/* Main Colony Viewport: Hybrid HD-2D (default), pure Diorama, or full 3D mesh */}
      {viewMode === 'diorama' ? (
        <DioramaColonyView
          snapshot={snapshot}
          selectedTaskId={selectedTaskId}
          focusNonce={focusNonce}
          reducedMotion={reducedMotion}
          onSelectSector={handleSelectSector}
          onResetSelection={() => store.resetView()}
        />
      ) : (
        <ColonyScene
          snapshot={snapshot}
          selectedTaskId={selectedTaskId}
          focusNonce={focusNonce}
          reducedMotion={reducedMotion}
          isLoading={isInitialLoading || connectionState === 'loading'}
          renderStyle={viewMode === 'hybrid' ? 'hybrid' : 'mesh'}
          onSelectSector={handleSelectSector}
          onResetSelection={() => store.resetView()}
          fallbackHeader={
            <TopBar
              connectionState={connectionState}
              repoName={snapshot.session.repoName}
              branch={snapshot.session.git.branch}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              onResetView={store.resetView}
              onOpenGallery={() => setGalleryOpen(true)}
            />
          }
        />
      )}

      {/* Top-left compact title chip, Diorama | 3D toggle & connection pill */}
      <TopBar
        connectionState={connectionState}
        repoName={snapshot.session.repoName}
        branch={snapshot.session.git.branch}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onResetView={store.resetView}
        onOpenGallery={() => setGalleryOpen(true)}
      />

      {/* Contextual status / offline / error banner */}
      <div className="pointer-events-none fixed left-4 right-[372px] top-20 z-20 flex max-w-2xl flex-col gap-2 max-md:right-4">
        <StatusBanner
          mode={mode}
          connectionState={connectionState}
          errorMessage={store.errorMessage}
          offlineSince={store.offlineSince}
          watcherHealth={store.watcherHealth}
          taskCount={snapshot.tasks.length}
          onRetryLive={store.retryLive}
          onSwitchToDemo={() => store.setMode('demo')}
          onDismissError={store.dismissError}
        />
      </div>

      {/* Floating Task Popover anchored bottom-left when a task is selected and inspector is closed */}
      {selectedTask && !inspectorOpen && (
        <div className="pointer-events-none fixed bottom-4 left-4 z-20">
          <TaskPopover
            task={selectedTask}
            agent={selectedAgent}
            onOpen={store.openInspector}
            onFocus={() => store.selectTask(selectedTask.id, { focus: true })}
            onArchive={() => store.toggleArchiveTask(selectedTask.id)}
            onClose={() => store.selectTask(null)}
          />
        </div>
      )}

      {/* Full Task / Brief / Report Inspector Drawer */}
      {selectedTask && inspectorOpen && (
        <TaskInspector
          task={selectedTask}
          agent={selectedAgent}
          session={snapshot.session}
          recentEvents={snapshot.recentEvents}
          onClose={store.closeInspector}
        />
      )}

      {/* Translucent Right Control Sidebar */}
      <Sidebar store={store} />

      {/* 3D Concept Render Gallery & Lightbox */}
      <RenderGalleryModal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onFocusAgent={handleFocusAgentFromGallery}
      />
    </main>
  );
}

export default App;
