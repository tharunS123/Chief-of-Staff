import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getEscTarget,
  inertProps,
  shouldTogglePlay,
  useFocusRequest,
} from './hud/keyboard';
import {
  getBreakpoint,
  getViewInsets,
  isShortSidebar,
  isWideCard,
  useViewport,
} from './hud/layout';
import { getConnectionBanner, getNeedsYouBanner, getStatusMessage } from './hud/missionStatus';
import { RenderGalleryModal } from './hud/RenderGalleryModal';
import { PlayButton } from './hud/ReplayControls';
import { Sidebar } from './hud/Sidebar';
import { StatusBanner, type BannerActions } from './hud/StatusBanner';
import { StatusButton } from './hud/StatusButton';
import { AgentCard, TaskPopover } from './hud/TaskPopover';
import { TopBar, type ColonyViewMode } from './hud/TopBar';
import { PANEL } from './hud/ui';
import { useAnnouncer } from './hud/useAnnouncer';
import { useMissionStore } from './lib/useMissionStore';
import { useReducedMotion } from './lib/useReducedMotion';
import { ColonyScene } from './scene/ColonyScene';
import { DioramaColonyView } from './scene/DioramaColonyView';

const HUB_NAME = 'chief-of-staff';

export function App() {
  const store = useMissionStore();
  const reducedMotion = useReducedMotion();
  const viewport = useViewport();
  const requestFocus = useFocusRequest();

  const [viewMode, setViewMode] = useState<ColonyViewMode>('3d');
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isSessionListOpen, setIsSessionListOpen] = useState(false);
  // The user's own choice beats the default until reload, except on phones, which start closed.
  const [sidebarChoice, setSidebarChoice] = useState<boolean | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  const { mode, connectionState, snapshot, selectedTask, inspectorOpen: isDetailsOpen } = store;
  const {
    selectTask,
    selectAgent,
    closeInspector,
    resetView,
    togglePlay,
    selectedTaskId,
    selectedAgentName,
  } = store;

  const breakpoint = getBreakpoint(viewport.width);
  const isPhone = breakpoint === 'phone';
  const isSidebarOpen = isPhone ? isSheetOpen : sidebarChoice ?? breakpoint === 'wide';
  // Details live in the sidebar: they open it when needed, and closing them closes it again.
  const isSidebarVisible = isSidebarOpen || isDetailsOpen;
  const isSheetVisible = isPhone && isSidebarVisible;

  const setSidebarOpen = useCallback(
    (isOpen: boolean) => {
      if (isPhone) setIsSheetOpen(isOpen);
      else setSidebarChoice(isOpen);
      if (!isOpen) setIsSessionListOpen(false);
    },
    [isPhone],
  );
  const openSidebar = useCallback(() => {
    setSidebarOpen(true);
    requestFocus(['sidebar-close']);
  }, [setSidebarOpen, requestFocus]);
  const hideSidebar = useCallback(() => {
    closeInspector();
    setSidebarOpen(false);
  }, [closeInspector, setSidebarOpen]);

  // ---- Details -------------------------------------------------------------------------------
  const detailsOpenerRef = useRef<{ openerId: string; taskId: string } | null>(null);
  const openDetails = useCallback(
    (taskId: string, openerId: string) => {
      detailsOpenerRef.current = { openerId, taskId };
      setIsSessionListOpen(false);
      selectTask(taskId, { focus: true, openInspector: true });
      requestFocus(['details-heading']);
    },
    [selectTask, requestFocus],
  );

  // Whatever closed it, put focus back where it came from if the focused control went with it.
  const wasOpenRef = useRef({ details: false, sidebar: isSidebarVisible });
  useEffect(() => {
    const was = wasOpenRef.current;
    wasOpenRef.current = { details: isDetailsOpen, sidebar: isSidebarVisible };
    const targets: string[] = [];
    if (was.details && !isDetailsOpen) {
      const opener = detailsOpenerRef.current;
      if (opener) targets.push(opener.openerId, `row:${opener.taskId}`);
      targets.push('tasks-heading');
    }
    if (was.sidebar && !isSidebarVisible) {
      if (isPhone) targets.push('card-open');
      targets.push('status-button');
    }
    if (targets.length > 0) requestFocus(targets, { onlyIfLost: true });
  }, [isDetailsOpen, isSidebarVisible, isPhone, requestFocus]);

  // ---- Selecting -----------------------------------------------------------------------------
  const selectFromList = useCallback(
    (taskId: string) => {
      selectTask(taskId, { focus: true });
      if (isPhone) setIsSheetOpen(false);
    },
    [selectTask, isPhone],
  );

  /** Shows an agent's task, archived or not; without one, a card that says so. */
  const showAgent = useCallback(
    (agentName: string, taskId: string | null = null) => {
      const ofAgent = snapshot.tasks.filter((task) => task.agentName === agentName);
      const task =
        ofAgent.find((t) => t.id === taskId) ?? ofAgent.find((t) => !t.archived) ?? ofAgent[0];
      if (task) selectTask(task.id, { focus: true });
      else selectAgent(agentName);
    },
    [snapshot.tasks, selectTask, selectAgent],
  );

  const closeCard = useCallback(() => {
    if (selectedTaskId) requestFocus([`row:${selectedTaskId}`, 'status-button'], { onlyIfLost: true });
    resetView();
  }, [selectedTaskId, requestFocus, resetView]);

  // ---- Banner --------------------------------------------------------------------------------
  const connectionBanner = getConnectionBanner({
    issue: store.issue,
    hasData: store.hasData,
    generatedAt: snapshot.generatedAt,
  });
  const getBanner = (isSidebarShown: boolean, openTaskId: string | null) =>
    connectionBanner ??
    getNeedsYouBanner({
      tasks: snapshot.tasks,
      isBlockVisible: isSidebarShown && openTaskId === null,
      openTaskId,
    });
  const banner = getBanner(isSidebarVisible, isDetailsOpen ? selectedTaskId : null);
  const { message, announce } = useAnnouncer(store, connectionBanner);

  const bannerActions: BannerActions = {
    onRetry: store.retryLive,
    onOpenDemo: () => store.setMode('demo'),
    onDismiss: store.dismissIssue,
    onChooseSession: () => {
      closeInspector();
      setSidebarOpen(true);
      setIsSessionListOpen(store.sessions.length > 0);
    },
    onOpenDetails: (taskId) => openDetails(taskId, 'banner-open'),
    onShowTasks: () => {
      closeInspector();
      openSidebar();
    },
  };

  // ---- Card and insets -----------------------------------------------------------------------
  const selectedAgent = snapshot.agents.find((agent) => agent.name === selectedAgentName) ?? null;
  const hasCard = (selectedTask !== null || selectedAgent !== null) && !isDetailsOpen;
  const isCardWide = isWideCard(viewport.width, isSidebarVisible);

  // The phone sheet covers the colony without moving it, so there the insets ignore what is open.
  const insets = getViewInsets({
    width: viewport.width,
    isSidebarVisible,
    hasBanner: (isPhone ? getBanner(false, null) : banner) !== null,
    hasCard: isPhone ? selectedTask !== null || selectedAgent !== null : hasCard,
  });
  const { top, right, bottom, left } = insets;
  const viewInsets = useMemo(() => ({ top, right, bottom, left }), [top, right, bottom, left]);

  // ---- Gallery -------------------------------------------------------------------------------
  const closeGallery = useCallback(() => {
    setIsGalleryOpen(false);
    requestFocus(['gallery-button'], { onlyIfLost: true });
  }, [requestFocus]);

  const showFromGallery = useCallback(
    (agentName: string) => {
      closeInspector();
      if (agentName === HUB_NAME) {
        resetView();
      } else {
        showAgent(agentName);
        requestFocus(['card-open']);
      }
    },
    [closeInspector, resetView, showAgent, requestFocus],
  );

  const agentsWithTasks = useMemo(
    () => new Set(snapshot.tasks.map((task) => task.agentName)),
    [snapshot.tasks],
  );

  // ---- Keyboard ------------------------------------------------------------------------------
  const isOverlayOpen = isGalleryOpen || isSessionListOpen || isSheetVisible;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        const target = getEscTarget({
          sessionList: isSessionListOpen,
          details: isDetailsOpen,
          sheet: isSheetVisible,
          card: hasCard,
        });
        if (target === 'session-list') setIsSessionListOpen(false);
        else if (target === 'details') closeInspector();
        else if (target === 'sheet') hideSidebar();
        else if (target === 'card') closeCard();
        else resetView();
      } else if (
        event.code === 'Space' &&
        shouldTogglePlay({ mode, isOverlayOpen, target: event.target })
      ) {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    hasCard,
    isDetailsOpen,
    isOverlayOpen,
    isSessionListOpen,
    isSheetVisible,
    closeCard,
    closeInspector,
    hideSidebar,
    resetView,
    togglePlay,
  ]);

  const status = getStatusMessage({
    hasData: store.hasData,
    connectionState,
    tasks: snapshot.tasks,
  });
  const isBehindModal = isGalleryOpen || isSheetVisible;

  // Order here is the Tab order: top bar, banner, sidebar, task card, colony.
  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-hud-sunken">
      <div {...inertProps(isBehindModal)}>
        <TopBar
          breakpoint={breakpoint}
          isBesideSidebar={breakpoint === 'wide' && isSidebarVisible}
          connectionState={connectionState}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onResetView={resetView}
          onOpenGallery={() => setIsGalleryOpen(true)}
          statusButton={
            !isPhone && !isSidebarVisible && <StatusButton {...status} onClick={openSidebar} />
          }
        />
        {banner && !isSheetVisible && (
          <div
            className={`fixed z-20 ${isPhone ? 'left-3 right-3 top-16' : 'left-4 top-[76px] max-w-[720px]'} ${
              !isPhone && (isSidebarVisible ? 'right-[392px]' : 'right-4')
            }`}
          >
            <StatusBanner
              banner={banner}
              layout={isPhone ? 'phone' : viewport.width - right < 560 ? 'side' : 'inline'}
              {...bannerActions}
            />
          </div>
        )}
      </div>

      {isSidebarVisible && (
        <div {...inertProps(isGalleryOpen)}>
          <Sidebar
            store={store}
            breakpoint={breakpoint}
            isShort={isShortSidebar(viewport)}
            banner={
              isSheetVisible && banner && <StatusBanner banner={banner} layout="phone" {...bannerActions} />
            }
            isSessionListOpen={isSessionListOpen}
            onSessionListOpenChange={setIsSessionListOpen}
            onClose={hideSidebar}
            onSelectTask={selectFromList}
            onOpenDetails={openDetails}
          />
        </div>
      )}

      {!isSheetVisible && (
        <div {...inertProps(isGalleryOpen)}>
          {hasCard ? (
            <div
              className={`fixed z-20 ${
                isPhone ? 'bottom-3 left-3 right-3' : `bottom-4 left-4 ${isCardWide ? 'max-w-[720px]' : 'max-w-[480px]'}`
              }`}
              style={isPhone ? undefined : { right: right + (isCardWide ? 142 : 16) }}
            >
              {selectedTask ? (
                <TaskPopover
                  task={selectedTask}
                  mode={mode}
                  isWide={isCardWide}
                  onOpenDetails={() => openDetails(selectedTask.id, 'card-open')}
                  onShowInColony={() => selectTask(selectedTask.id, { focus: true })}
                  onToggleArchive={() => store.toggleArchiveTask(selectedTask.id)}
                  onClose={closeCard}
                />
              ) : (
                <AgentCard agent={selectedAgent!} isWide={isCardWide} onClose={closeCard} />
              )}
            </div>
          ) : (
            isPhone && (
              <div
                className={`fixed bottom-3 left-3 right-3 z-20 flex h-14 items-center gap-2 rounded-xl px-2 ${PANEL}`}
              >
                <StatusButton {...status} onClick={openSidebar} isFullWidth />
                {mode === 'demo' && <PlayButton isPlaying={store.isPlaying} onClick={togglePlay} />}
              </div>
            )
          )}
        </div>
      )}

      {/* Its own stacking context, so labels and beacons can never rise above a panel. */}
      <div data-colony className="absolute inset-0 isolate z-0" {...inertProps(isBehindModal)}>
        {viewMode === 'diorama' ? (
          <DioramaColonyView
            snapshot={snapshot}
            selectedTaskId={selectedTaskId}
            focusNonce={store.focusNonce}
            reducedMotion={reducedMotion}
            viewInsets={viewInsets}
            onSelectSector={showAgent}
            onResetSelection={resetView}
          />
        ) : (
          <ColonyScene
            snapshot={snapshot}
            selectedTaskId={selectedTaskId}
            focusNonce={store.focusNonce}
            reducedMotion={reducedMotion}
            isLoading={!store.hasData && connectionState === 'loading'}
            renderStyle={viewMode === '3d' ? 'hybrid' : 'mesh'}
            viewInsets={viewInsets}
            onSelectSector={showAgent}
            onResetSelection={resetView}
          />
        )}
      </div>

      <RenderGalleryModal
        open={isGalleryOpen}
        agentsWithTasks={agentsWithTasks}
        onClose={closeGallery}
        onFocusAgent={showFromGallery}
        onAnnounce={announce}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {message}
      </p>
    </main>
  );
}

export default App;
