import { STATUS_STYLES } from '../lib/palette';
import type { TaskStatus } from '../types/mission';

/** Colour a status speaks with: its own for states that need noticing, the agent's otherwise. */
export function getStatusColor(status: TaskStatus | null, accentHex: string): string {
  switch (status) {
    case 'blocked':
    case 'verifying':
    case 'done':
    case 'partial':
      return STATUS_STYLES[status].rimHex;
    case 'queued':
      return '#CBD5E1';
    default:
      return accentHex;
  }
}
