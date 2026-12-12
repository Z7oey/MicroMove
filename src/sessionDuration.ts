import type { Exercise } from "./data/exercises";
import type { SessionPlan } from "./types";

export const DEFAULT_MOVEMENT_SEC = 15;
export const MIN_MOVEMENT_SEC = 10;
export const MAX_MOVEMENT_SEC = 35;
export const MOVEMENT_STEP_SEC = 5;
export const GROUP_STEP_SEC = 15;

export function movementDuration(value: number) {
  const seconds = Number.isFinite(value) ? value : DEFAULT_MOVEMENT_SEC;
  return Math.min(MAX_MOVEMENT_SEC, Math.max(MIN_MOVEMENT_SEC, Math.round(seconds / MOVEMENT_STEP_SEC) * MOVEMENT_STEP_SEC));
}
export function normalizeMovements(movements: Exercise[]): Exercise[] {
  return movements.map((movement) => ({ ...movement, duration: movementDuration(movement.duration) }));
}
export function movementTotal(movements: Pick<Exercise, "duration">[]) {
  return movements.reduce((sum, movement) => sum + movement.duration, 0);
}
export function durationCapacity(movements: Exercise[]) {
  return movements.reduce((capacity, movement) => ({
    increase: capacity.increase + MAX_MOVEMENT_SEC - movementDuration(movement.duration),
    decrease: capacity.decrease + movementDuration(movement.duration) - MIN_MOVEMENT_SEC
  }), { increase: 0, decrease: 0 });
}
export function changeMovementDuration(movements: Exercise[], id: string, delta: number) {
  return normalizeMovements(movements).map((movement) => movement.id === id
    ? { ...movement, duration: movementDuration(movement.duration + delta) }
    : movement);
}
export function changeGroupDuration(movements: Exercise[], delta: number): Exercise[] {
  const normalized = normalizeMovements(movements);
  if (Math.abs(delta) !== GROUP_STEP_SEC) return normalized;
  const capacity = durationCapacity(normalized);
  if ((delta > 0 ? capacity.increase : capacity.decrease) < GROUP_STEP_SEC) return normalized;
  const next = normalized.map((movement) => ({ ...movement }));
  let remaining = GROUP_STEP_SEC;
  // The preflight capacity check makes the whole 15-second change atomic.
  while (remaining > 0) {
    for (const movement of next) {
      if (!remaining) break;
      const candidate = movement.duration + Math.sign(delta) * MOVEMENT_STEP_SEC;
      if (candidate < MIN_MOVEMENT_SEC || candidate > MAX_MOVEMENT_SEC) continue;
      movement.duration = candidate;
      remaining -= MOVEMENT_STEP_SEC;
    }
  }
  return next;
}
export function normalizeSessionPlan(plan: SessionPlan): SessionPlan {
  const exercises = normalizeMovements(plan.exercises);
  const plannedDurationSec = movementTotal(exercises);
  return { ...plan, exercises, plannedDurationSec, preferences: {
    ...plan.preferences, sessionDurationSec: plannedDurationSec, durationMin: plannedDurationSec / 60
  } };
}
