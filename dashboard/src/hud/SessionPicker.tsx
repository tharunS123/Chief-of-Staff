import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronsUpDown, Loader2 } from 'lucide-react';
import type { SessionsStatus } from '../lib/useMissionStore';
import type { SessionSummary } from '../types/mission';
import { getSessionBadge, getSessionTitle, getSourceLabel, groupSessions } from './sessions';
import { QUIET_BUTTON, RelativeTime } from './ui';

interface SessionPickerProps {
  sessions: ReadonlyArray<SessionSummary>;
  selectedSessionId: string | null;
  status: SessionsStatus;
  /** What the disabled button says when there is no list to open. */
  emptyText: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onChoose: (sessionId: string) => void;
  onRefresh: () => void;
}

export function SessionPicker({
  sessions,
  selectedSessionId,
  status,
  emptyText,
  isOpen: isOpenRequested,
  onOpenChange,
  onChoose,
  onRefresh,
}: SessionPickerProps) {
  const isOpen = isOpenRequested && sessions.length > 0;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const groups = groupSessions(sessions);
  const ordered = groups.flatMap((group) => group.sessions);
  const current = sessions.find((session) => session.id === selectedSessionId) ?? null;
  // The list refreshes while open, so follow the session, not its position.
  const activeSession = ordered.find((s) => s.id === activeId) ?? current ?? ordered[0] ?? null;
  const optionId = (sessionId: string) => `session-option-${sessionId}`;

  // Opening always starts on the current session and asks for a fresh list. The old one stays usable.
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  useEffect(() => {
    if (!isOpen) return;
    setActiveId(null);
    listRef.current?.focus();
    refreshRef.current();
  }, [isOpen]);

  const activeSessionId = activeSession?.id;
  useEffect(() => {
    if (!isOpen || !activeSessionId) return;
    document.getElementById(optionId(activeSessionId))?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, activeSessionId]);

  const close = () => {
    onOpenChange(false);
    buttonRef.current?.focus();
  };

  const choose = (sessionId: string) => {
    onChoose(sessionId);
    close();
  };

  const onListKeyDown = (event: KeyboardEvent) => {
    const index = ordered.findIndex((session) => session.id === activeSessionId);
    const moves: Record<string, number> = {
      ArrowDown: Math.min(index + 1, ordered.length - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: ordered.length - 1,
    };
    const next = moves[event.key];
    if (next !== undefined) {
      setActiveId(ordered[next]?.id ?? null);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      close();
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target === listRef.current) {
      if (activeSessionId) choose(activeSessionId);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const title = current ? getSessionTitle(current.label) : emptyText;

  return (
    <div className="relative">
      <span id="session-label" className="mb-1 block text-xs font-medium text-slate-300">
        Session
      </span>
      <button
        ref={buttonRef}
        type="button"
        data-focus-id="session-button"
        disabled={sessions.length === 0}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={
          current
            ? `Session: ${[title, current.repoName].filter(Boolean).join(', ')}`
            : `Session: ${title}`
        }
        title={title}
        onClick={() => onOpenChange(!isOpen)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          onOpenChange(true);
        }}
        className="flex h-10 w-full items-center gap-2 rounded-lg border border-hud-line-strong bg-hud-sunken px-3 text-left text-[13px] font-medium text-slate-100 transition enabled:hover:border-slate-400 disabled:text-slate-400"
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {isOpen && (
        <div
          ref={popupRef}
          onKeyDown={onListKeyDown}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next === buttonRef.current || popupRef.current?.contains(next)) return;
            onOpenChange(false);
          }}
          className="colony-scroll absolute inset-x-0 top-full z-10 mt-1 max-h-[360px] overflow-y-auto rounded-xl border border-hud-line-strong bg-hud-raised p-1.5 shadow-popover"
        >
          {status === 'error' && (
            <p className="mb-1 flex items-center justify-between gap-2 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs text-rose-100">
              Couldn&apos;t refresh the list.
              <button
                type="button"
                onClick={() => {
                  onRefresh();
                  listRef.current?.focus();
                }}
                className={`${QUIET_BUTTON} h-7 px-2.5 text-[11px]`}
              >
                Try again
              </button>
            </p>
          )}
          <div
            ref={listRef}
            role="listbox"
            tabIndex={0}
            aria-labelledby="session-label"
            aria-busy={status === 'loading'}
            aria-activedescendant={activeSessionId ? optionId(activeSessionId) : undefined}
            className="outline-none"
          >
            {groups.map((group, groupIndex) => (
              <div key={group.label} role="group" aria-labelledby={`session-group-${groupIndex}`}>
                <div
                  id={`session-group-${groupIndex}`}
                  role="presentation"
                  className="flex items-center justify-between px-2.5 pb-1 pt-2 text-[11px] font-semibold text-slate-400"
                >
                  {group.label}
                  {groupIndex === 0 && status === 'loading' && (
                    <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                  )}
                </div>
                {group.sessions.map((session) => (
                  <SessionOption
                    key={session.id}
                    id={optionId(session.id)}
                    session={session}
                    isCurrent={session.id === selectedSessionId}
                    isActive={session.id === activeSessionId}
                    onPointTo={() => setActiveId(session.id)}
                    onChoose={() => choose(session.id)}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SessionOption({
  id,
  session,
  isCurrent,
  isActive,
  onPointTo,
  onChoose,
}: {
  id: string;
  session: SessionSummary;
  isCurrent: boolean;
  isActive: boolean;
  onPointTo: () => void;
  onChoose: () => void;
}) {
  const badge = getSessionBadge(session);
  const place = [
    session.repoName,
    session.branch ?? 'No Git branch',
    getSourceLabel(session.source),
  ].filter(Boolean);

  return (
    <div
      id={id}
      role="option"
      aria-selected={isCurrent}
      onMouseMove={onPointTo}
      onClick={onChoose}
      className={`flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 outline-offset-[-2px] ${
        isActive ? 'bg-slate-500/25 outline outline-2 outline-orange-500' : ''
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className={`line-clamp-2 text-[13px] font-medium ${isCurrent ? 'text-orange-200' : 'text-slate-100'}`}>
          {getSessionTitle(session.label)}
        </p>
        <p className="mt-0.5 break-words text-[11px] leading-4 text-slate-300">
          {place.join(' · ')}
          {session.updatedAt && (
            <>
              {' · '}
              <RelativeTime iso={session.updatedAt} />
            </>
          )}
        </p>
      </div>
      {badge && (
        <span
          className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${
            session.blockedCount > 0 ? 'bg-amber-500/25 text-amber-100' : 'bg-slate-500/25 text-slate-200'
          }`}
        >
          {badge}
        </span>
      )}
    </div>
  );
}
