import { useCallback, useEffect, useRef, useState } from 'react';
import { needsYou } from '../lib/palette';
import type { MissionStore } from '../lib/useMissionStore';
import { areAllFinished, getBannerText, type HudBanner } from './missionStatus';

/**
 * Feeds the app's one polite live region. Speaks only for changes worth interrupting for: a new
 * "needs you", a connection change, everything done, and each step while the demo plays. The first
 * look at a session is the starting point, not news.
 */
export function useAnnouncer(
  store: MissionStore,
  connectionBanner: HudBanner | null,
): { message: string; announce: (message: string) => void } {
  const [message, setMessage] = useState('');
  const announce = useCallback((next: string) => {
    // A repeat of the same words needs a different string to be read again.
    setMessage((prev) => (prev === next && next !== '' ? `${next}\u00A0` : next));
  }, []);

  const { mode, hasData, snapshot, frameIndex, frameCount, isPlaying, activeScenario } = store;
  const { tasks } = snapshot;

  // Keyed by kind, so the background retries behind one outage are announced once. Comes before the
  // task news below, which matters more when both change at once.
  const bannerKey =
    connectionBanner?.kind === 'watcher-error'
      ? `watcher-error:${connectionBanner.code}`
      : connectionBanner?.kind ?? null;
  const bannerRef = useRef(connectionBanner);
  bannerRef.current = connectionBanner;
  const isLiveConnected = mode === 'live' && store.connectionState === 'live';
  const isConnectedRef = useRef(isLiveConnected);
  isConnectedRef.current = isLiveConnected;
  const lastBannerKey = useRef<string | null>(null);
  useEffect(() => {
    const prevKey = lastBannerKey.current;
    lastBannerKey.current = bannerKey;
    if (bannerRef.current) announce(getBannerText(bannerRef.current));
    else if (prevKey !== null) announce(isConnectedRef.current ? 'Live Watcher connected' : '');
  }, [bannerKey, announce]);

  const sessionKey = mode === 'live' && hasData ? snapshot.session.id : null;

  const seen = useRef<{ key: string | null; waiting: Set<string>; isAllDone: boolean }>({
    key: null,
    waiting: new Set(),
    isAllDone: false,
  });
  useEffect(() => {
    const waiting = tasks.filter(needsYou);
    const isAllDone = areAllFinished(tasks);
    const prev = seen.current;
    seen.current = { key: sessionKey, waiting: new Set(waiting.map((t) => t.id)), isAllDone };
    if (sessionKey === null || prev.key !== sessionKey) return;

    const news = waiting
      .filter((task) => !prev.waiting.has(task.id))
      .map((task) => getBannerText({ kind: 'needs-you', task }));
    if (isAllDone && !prev.isAllDone) news.push(`All ${tasks.length} tasks done`);
    if (news.length > 0) announce(news.join(' '));
  }, [sessionKey, tasks, announce]);

  // Playback stops as it reaches the last step, so what counts is whether it was playing before.
  const playback = useRef({ frameIndex, isPlaying });
  useEffect(() => {
    const prev = playback.current;
    playback.current = { frameIndex, isPlaying };
    if (mode !== 'demo' || !prev.isPlaying || prev.frameIndex === frameIndex) return;
    announce(`Step ${frameIndex + 1} of ${frameCount}: ${activeScenario.frames[frameIndex]!.label}`);
  }, [mode, frameIndex, isPlaying, frameCount, activeScenario, announce]);

  return { message, announce };
}
