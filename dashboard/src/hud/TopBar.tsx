import type { ReactNode } from 'react';
import { Box, Images, Layers, Loader2, PlaySquare, Radio, RotateCcw, Sparkles, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../lib/useMissionStore';
import type { Breakpoint } from './layout';
import { IconButton, PANEL } from './ui';

/** '3d' is the rendered colony, 'mesh' the plain-shapes version of the same scene. */
export type ColonyViewMode = '3d' | 'diorama' | 'mesh';

const VIEWS: ReadonlyArray<{ id: ColonyViewMode; label: string; hint: string; Icon: typeof Box }> = [
  { id: '3d', label: '3D', hint: 'Rendered buildings you can orbit', Icon: Sparkles },
  { id: 'diorama', label: 'Diorama', hint: 'Flat 2D view', Icon: Layers },
  { id: 'mesh', label: 'Mesh', hint: 'Plain 3D shapes', Icon: Box },
];

const PILLS: Record<ConnectionState, { label: string; Icon: typeof Box; className: string }> = {
  demo: {
    label: 'Demo Replay',
    Icon: PlaySquare,
    className: 'border-orange-400/40 bg-orange-500/15 text-orange-200',
  },
  live: {
    label: 'Live Watcher',
    Icon: Radio,
    className: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  },
  loading: {
    label: 'Connecting',
    Icon: Loader2,
    className: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  },
  offline: {
    label: 'Offline',
    Icon: WifiOff,
    className: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  },
  error: {
    label: 'Error',
    Icon: WifiOff,
    className: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
  },
};

interface TopBarProps {
  breakpoint?: Breakpoint;
  /** Leaves room for the full-height sidebar at wide widths. */
  isBesideSidebar?: boolean;
  connectionState: ConnectionState;
  viewMode: ColonyViewMode;
  onChangeViewMode: (mode: ColonyViewMode) => void;
  onResetView: () => void;
  onOpenGallery: () => void;
  /** Shown at the right end while the sidebar is closed. */
  statusButton?: ReactNode;
}

export function TopBar({
  breakpoint = 'wide',
  isBesideSidebar = false,
  connectionState,
  viewMode,
  onChangeViewMode,
  onResetView,
  onOpenGallery,
  statusButton,
}: TopBarProps) {
  const isPhone = breakpoint === 'phone';
  const isWide = breakpoint === 'wide';
  const pill = PILLS[connectionState];

  const position = isPhone
    ? 'left-3 right-3 top-3 h-11 gap-1 px-1.5'
    : `left-4 top-4 h-[52px] gap-3 px-3 ${isBesideSidebar ? 'right-[392px]' : 'right-4'}`;

  return (
    <header
      className={`fixed z-20 flex items-center whitespace-nowrap rounded-xl ${PANEL} ${position}`}
    >
      {!isPhone && (
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-purple-600 to-orange-700 text-xs font-bold text-white"
        >
          CS
        </span>
      )}
      <h1 className={isWide ? 'text-sm font-semibold leading-tight text-white' : 'sr-only'}>
        Chief of Staff
        <span className="block text-[11px] font-medium text-slate-400">Mission Control</span>
      </h1>

      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${pill.className}`}
      >
        <pill.Icon
          aria-hidden="true"
          className={`h-3 w-3 ${connectionState === 'loading' ? 'animate-spin' : ''}`}
        />
        {pill.label}
      </span>

      <div
        role="group"
        aria-label="Colony view"
        className={`flex items-center gap-0.5 rounded-lg bg-hud-sunken ${isPhone ? 'ml-auto' : 'p-0.5'}`}
      >
        {VIEWS.map(({ id, label, hint, Icon }) => {
          const isActive = viewMode === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isActive}
              aria-label={isPhone ? label : undefined}
              title={isPhone ? `${label}: ${hint}` : hint}
              onClick={() => onChangeViewMode(id)}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
                isPhone ? 'w-9' : 'px-3'
              } ${isActive ? 'bg-orange-500 text-slate-950' : 'text-slate-300 hover:bg-hud-raised hover:text-white'}`}
            >
              <Icon aria-hidden="true" className="h-3.5 w-3.5" />
              {!isPhone && label}
            </button>
          );
        })}
      </div>

      <div className={`flex items-center ${isPhone ? '' : 'ml-auto gap-1'}`}>
        {isWide ? (
          <>
            <BarButton title="Reset view (Esc)" onClick={onResetView}>
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              Reset view
            </BarButton>
            <BarButton data-focus-id="gallery-button" onClick={onOpenGallery}>
              <Images aria-hidden="true" className="h-3.5 w-3.5" />
              Gallery
            </BarButton>
          </>
        ) : (
          <>
            <IconButton label="Reset view" hint="Reset view (Esc)" onClick={onResetView}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
            </IconButton>
            <IconButton label="Gallery" data-focus-id="gallery-button" onClick={onOpenGallery}>
              <Images aria-hidden="true" className="h-4 w-4" />
            </IconButton>
          </>
        )}
        {statusButton}
      </div>
    </header>
  );
}

function BarButton({
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button
      type="button"
      className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-200 transition hover:bg-hud-raised hover:text-white"
      {...rest}
    >
      {children}
    </button>
  );
}
