import { useEffect, useRef } from 'react';

export type CameraCommand = { kind: 'overview' } | { kind: 'focus'; agentName: string };

/**
 * The one rule for who may move the camera: only a new `focusNonce`. Mounting, selecting without
 * focus, and snapshot updates never issue a command, so a live feed can't tug at a view the user is
 * steering. `focusAgentName` is read at the moment the nonce changes; null means "back to overview".
 */
export function useCameraCommand(
  focusNonce: number,
  focusAgentName: string | null,
  onCommand: (command: CameraCommand) => void,
): void {
  const seenNonce = useRef(focusNonce);
  const latest = useRef({ focusAgentName, onCommand });

  useEffect(() => {
    latest.current = { focusAgentName, onCommand };
  });

  useEffect(() => {
    if (seenNonce.current === focusNonce) return;
    seenNonce.current = focusNonce;
    const { focusAgentName: agentName, onCommand: run } = latest.current;
    run(agentName === null ? { kind: 'overview' } : { kind: 'focus', agentName });
  }, [focusNonce]);
}
