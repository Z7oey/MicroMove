import { addDays, isValidCompletedSession, localDateString } from "../utils";
import type { CompletedSession } from "../types";
import type { QuestInstance } from "./types";

export function rechargeStats(sessions: CompletedSession[], quests: QuestInstance[], now = new Date()) {
  const today = localDateString(now);
  const valid = sessions.filter(isValidCompletedSession);
  const completed = quests.filter((quest) => quest.status === "completed" && quest.completedAt && quest.completedDate);
  // Keep stored legacy civil dates intact, including after timezone changes.
  const dates = new Set([...valid.map((session) => session.date), ...completed.map((quest) => quest.completedDate!)]);
  let cursor = new Date(now);
  let streak = 0;
  while (dates.has(localDateString(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  const todaySessions = valid.filter((session) => session.date === today);
  const todayQuests = completed.filter((quest) => quest.completedDate === today);
  const counts = (items: QuestInstance[]) => ({ physical: items.filter((q) => q.quest.type === "physical").length, mental: items.filter((q) => q.quest.type === "mental").length });
  return {
    dates, streak, rechargedToday: dates.has(today), days: dates.size,
    today: { stretch: todaySessions.length, tasks: todayQuests.length, ...counts(todayQuests), seconds: todaySessions.reduce((sum, session) => sum + session.actualCompletedSec, 0) },
    total: { stretch: valid.length, tasks: completed.length, ...counts(completed), seconds: valid.reduce((sum, session) => sum + session.actualCompletedSec, 0) }
  };
}
export type RechargeStats = ReturnType<typeof rechargeStats>;
