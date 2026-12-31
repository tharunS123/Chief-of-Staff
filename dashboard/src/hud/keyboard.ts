import { useCallback, useEffect, useState } from 'react';

export type EscTarget = 'session-list' | 'details' | 'sheet' | 'card' | 'view';

/**
 * Esc closes one thing per press. With nothing open it resets the view. The gallery and its enlarged
 * image sit above all of these and take the key first (see RenderGalleryModal).
 */
export function getEscTarget(open: {
  sessionList: boolean;
  details: boolean;
  sheet: boolean;
  card: boolean;
}): EscTarget {
  if (open.sessionList) return 'session-list';
  if (open.details) return 'details';
  if (open.sheet) return 'sheet';
  if (open.card) return 'card';
  return 'view';
}

const CONTROL_SELECTOR =
  'a[href], button, input, select, textarea, summary, [contenteditable="true"], [role="button"], [role="option"], [role="listbox"]';

/**
 * Space plays or pauses only from the page itself, the colony, or the replay slider. Anywhere else
 * it keeps its normal job, so a focused button still gets pressed.
 */
export function shouldTogglePlay({
  mode,
  isOverlayOpen,
  target,
}: {
  mode: 'demo' | 'live';
  isOverlayOpen: boolean;
  target: EventTarget | null;
}): boolean {
  if (mode !== 'demo' || isOverlayOpen) return false;
  if (!(target instanceof Element)) return true;
  if (target === document.body || target === document.documentElement) return true;
  if (target.closest('[data-replay-slider]')) return true;
  return target.closest('[data-colony]') !== null && target.closest(CONTROL_SELECTOR) === null;
}

const TABBABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/** Keeps Tab inside a modal. The rest of the page is inert, but the browser's own UI is not. */
export function trapTab(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, root: HTMLElement) {
  if (event.key !== 'Tab') return;
  const items = [...root.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)].filter(
    (el) => el.closest('[inert]') === null,
  );
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  const isInside = root.contains(active) && active !== root;
  if (!isInside || active === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

/** React 18 has no `inert` prop type, so it goes in as a plain attribute. */
export function inertProps(isInert: boolean): { inert?: '' } {
  return isInert ? { inert: '' } : {};
}

interface FocusRequest {
  ids: string[];
  isOnlyIfLost: boolean;
}

/**
 * Moves focus after the next render to the first `data-focus-id` that exists. With `onlyIfLost`, it
 * acts only when the focused control has gone, so it never pulls focus from where the user put it.
 */
export function useFocusRequest(): (ids: string[], opts?: { onlyIfLost?: boolean }) => void {
  const [request, setRequest] = useState<FocusRequest | null>(null);

  useEffect(() => {
    if (!request) return;
    const active = document.activeElement;
    if (request.isOnlyIfLost && active !== null && active !== document.body) return;
    const candidates = [...document.querySelectorAll<HTMLElement>('[data-focus-id]')];
    for (const id of request.ids) {
      const el = candidates.find((candidate) => candidate.dataset.focusId === id);
      if (!el || el.closest('[inert]')) continue;
      el.focus();
      if (document.activeElement === el) return;
    }
  }, [request]);

  return useCallback((ids, opts) => {
    setRequest({ ids, isOnlyIfLost: opts?.onlyIfLost ?? false });
  }, []);
}
