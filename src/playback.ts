import type { SessionPlan } from "./types";

export type PlaybackState = {
  index: number;
  phase: "preparation" | "transition" | "exercise";
  preparationRemainingSec: number;
  transitionRemainingSec: number;
  remainingSec: number;
  actualCompletedSec: number;
  running: boolean;
  finished: boolean;
  completedExerciseIds: string[];
};
export type PlaybackAction =
  | { type: "tick" }
  | { type: "start" }
  | { type: "show"; index: number }
  | { type: "running"; value: boolean }
  | { type: "toggle-running" }
  | { type: "restart" }
  | { type: "skip" }
  | { type: "finish" };

export function initialPlayback(plan: SessionPlan): PlaybackState {
  return { index: 0, phase: "preparation", preparationRemainingSec: 5,
    transitionRemainingSec: 3, remainingSec: plan.exercises[0]?.duration ?? 15,
    actualCompletedSec: 0, running: true, finished: false, completedExerciseIds: [] };
}
export function advancePlayback(state: PlaybackState, action: PlaybackAction, plan: SessionPlan): PlaybackState {
  const lastIndex = plan.exercises.length - 1;
  const current = plan.exercises[state.index];
  const show = (index: number): PlaybackState => plan.exercises[index]
    ? { ...state, index, phase: "exercise", remainingSec: plan.exercises[index].duration, running: true }
    : state;
  const next = (completed: PlaybackState): PlaybackState => {
    if (completed.index >= lastIndex) return { ...completed, running: false, finished: true };
    if (plan.source === "single" && plan.exercises.length > 1) return { ...completed, phase: "transition", transitionRemainingSec: 3, running: true };
    return { ...completed, index: completed.index + 1, phase: "exercise", remainingSec: plan.exercises[completed.index + 1].duration, running: true };
  };
  switch (action.type) {
    case "running": return { ...state, running: action.value };
    case "toggle-running": return { ...state, running: !state.running };
    case "start": return { ...state, phase: "exercise", remainingSec: current.duration, running: true };
    case "show": return show(action.index);
    case "restart": return { ...state, remainingSec: current.duration, running: true };
    case "finish": return { ...state, running: false, finished: true };
    case "skip": return next(state);
    case "tick": {
      if (!state.running || state.finished) return state;
      if (state.phase === "preparation") return state.preparationRemainingSec > 1
        ? { ...state, preparationRemainingSec: state.preparationRemainingSec - 1 }
        : { ...state, preparationRemainingSec: 0, phase: "exercise", remainingSec: current.duration };
      if (state.phase === "transition") return state.transitionRemainingSec > 1
        ? { ...state, transitionRemainingSec: state.transitionRemainingSec - 1 }
        : { ...show(Math.min(state.index + 1, lastIndex)), transitionRemainingSec: 3 };
      const remainingSec = Math.max(0, state.remainingSec - 1);
      const progressed = { ...state, remainingSec, actualCompletedSec: state.actualCompletedSec + 1 };
      if (remainingSec > 0) return progressed;
      const completedExerciseIds = state.completedExerciseIds.includes(current.id)
        ? state.completedExerciseIds : [...state.completedExerciseIds, current.id];
      return next({ ...progressed, completedExerciseIds });
    }
  }
}
