/** Time constant of camera moves; they settle in roughly five times this. */
const GLIDE_SECONDS = 0.2;

/**
 * Moves every value in `pose` one frame towards `goal`. Critically damped, so there is no overshoot,
 * and a goal that changes mid-move picks up the current speed instead of restarting.
 * Returns true once everything has come to rest, exactly on the goal.
 */
export function stepSprings<K extends string>(
  keys: ReadonlyArray<K>,
  pose: Record<K, number>,
  goal: Readonly<Record<K, number>>,
  velocity: Record<K, number>,
  tolerance: Readonly<Record<K, number>>,
  deltaSeconds: number,
): boolean {
  const dt = Math.min(deltaSeconds, 0.05);
  const omega = 1 / GLIDE_SECONDS;
  const decay = Math.exp(-omega * dt);
  let settled = true;
  for (const key of keys) {
    const gap = pose[key] - goal[key];
    const push = velocity[key] + omega * gap;
    pose[key] = goal[key] + (gap + push * dt) * decay;
    velocity[key] = (velocity[key] - omega * push * dt) * decay;
    if (
      Math.abs(pose[key] - goal[key]) > tolerance[key] ||
      Math.abs(velocity[key]) > tolerance[key] * 10
    ) {
      settled = false;
    }
  }
  if (settled) {
    for (const key of keys) {
      pose[key] = goal[key];
      velocity[key] = 0;
    }
  }
  return settled;
}
