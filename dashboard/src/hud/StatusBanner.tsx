import type { ReactNode } from 'react';
import { AlertTriangle, HelpCircle, WifiOff } from 'lucide-react';
import { shortAgentLabel } from '../lib/palette';
import { getBannerText, getQuestionText, type HudBanner } from './missionStatus';
import { PRIMARY_BUTTON, QUIET_BUTTON, RelativeTime } from './ui';

export interface BannerActions {
  onRetry: () => void;
  onOpenDemo: () => void;
  onDismiss: () => void;
  onChooseSession: () => void;
  onOpenDetails: (taskId: string) => void;
  onShowTasks: () => void;
}

interface StatusBannerProps extends BannerActions {
  banner: HudBanner;
  /** 'inline' has room for 2 lines beside the buttons, 'side' stacks the buttons, 'phone' puts two buttons below. */
  layout?: 'inline' | 'side' | 'phone';
}

type Action = { label: string; onClick: () => void; isPrimary?: boolean };

function getActions(banner: HudBanner, on: BannerActions): Action[] {
  switch (banner.kind) {
    case 'never-connected':
      return [
        { label: 'Try again', onClick: on.onRetry, isPrimary: true },
        { label: 'Open Demo Replay', onClick: on.onOpenDemo },
      ];
    case 'connection-lost':
      return [
        { label: 'Reconnect now', onClick: on.onRetry, isPrimary: true },
        { label: 'Open Demo Replay', onClick: on.onOpenDemo },
      ];
    case 'watcher-error':
      return [
        { label: 'Try again', onClick: on.onRetry, isPrimary: true },
        ...(banner.canDismiss ? [{ label: 'Dismiss', onClick: on.onDismiss }] : []),
      ];
    case 'session-gone':
      return [{ label: 'Choose session', onClick: on.onChooseSession, isPrimary: true }];
    case 'unreadable-update':
      return [{ label: 'Dismiss', onClick: on.onDismiss }];
    case 'needs-you':
      return [
        {
          label: 'Open details',
          onClick: () => on.onOpenDetails(banner.task.id),
          isPrimary: true,
        },
      ];
    case 'needs-you-many':
      return [{ label: 'Show tasks', onClick: on.onShowTasks, isPrimary: true }];
  }
}

function getMessage(banner: HudBanner): ReactNode {
  switch (banner.kind) {
    case 'never-connected':
      return (
        <>
          Can&apos;t reach Live Watcher. Run{' '}
          <code className="rounded bg-hud-sunken px-1 font-mono text-[11px]">npm run start:server</code>{' '}
          in the dashboard folder, then try again.
        </>
      );
    case 'connection-lost':
      return (
        <>
          Live Watcher disconnected. Showing data from <RelativeTime iso={banner.since} />.
          Reconnecting…
        </>
      );
    case 'needs-you':
      return (
        <>
          <strong className="font-semibold text-amber-200">
            {shortAgentLabel(banner.task.agentName)} needs you:
          </strong>{' '}
          {getQuestionText(banner.task)}
        </>
      );
    default:
      return getBannerText(banner);
  }
}

const ICONS: Record<HudBanner['kind'], typeof WifiOff> = {
  'never-connected': WifiOff,
  'connection-lost': WifiOff,
  'watcher-error': AlertTriangle,
  'session-gone': AlertTriangle,
  'unreadable-update': AlertTriangle,
  'needs-you': HelpCircle,
  'needs-you-many': HelpCircle,
};

/** Changes are announced by the app's one live region, so this has no live role of its own. */
export function StatusBanner({ banner, layout = 'inline', ...on }: StatusBannerProps) {
  const actions = getActions(banner, on);
  const isRed = banner.kind === 'watcher-error' || banner.kind === 'session-gone';
  const Icon = ICONS[banner.kind];
  const hasButtonsBelow = layout === 'phone' && actions.length > 1;
  const isStacked = layout === 'side' && actions.length > 1;

  return (
    <section
      aria-label="Status"
      className={`flex rounded-xl border bg-hud-panel text-xs text-slate-100 shadow-panel ${
        isRed ? 'border-rose-400/50' : 'border-amber-400/50'
      } ${
        layout === 'phone'
          ? `max-h-[88px] ${hasButtonsBelow ? 'flex-col gap-1 px-3 py-1.5' : 'items-center gap-3 px-3 py-2'}`
          : `max-h-16 items-center gap-3 ${isStacked ? 'px-3 py-1' : 'px-3.5 py-2'}`
      }`}
    >
      {layout === 'inline' && (
        <Icon
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${isRed ? 'text-rose-300' : 'text-amber-300'}`}
        />
      )}
      <p
        title={banner.kind === 'needs-you' ? getQuestionText(banner.task) : undefined}
        className={`min-w-0 flex-1 leading-4 ${
          isStacked || (layout === 'phone' && !hasButtonsBelow) ? 'line-clamp-3' : 'line-clamp-2'
        } ${isStacked ? 'text-[11px]' : ''}`}
      >
        {getMessage(banner)}
      </p>
      <div className={`flex shrink-0 gap-1.5 ${isStacked ? 'flex-col gap-1' : ''}`}>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            data-focus-id={action.label === 'Open details' ? 'banner-open' : undefined}
            onClick={action.onClick}
            className={`${action.isPrimary ? PRIMARY_BUTTON : QUIET_BUTTON} whitespace-nowrap px-2.5 text-[11px] ${
              isStacked ? 'h-[26px]' : 'h-7'
            }`}
          >
            {action.label}
          </button>
        ))}
      </div>
    </section>
  );
}
