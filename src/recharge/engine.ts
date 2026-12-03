import data from "../data/recharge.json";
import { localDateString } from "../utils";
import type { QuestCatalog, QuestSnapshot, QuestState, Trigger } from "./types";

export const rechargeCatalog = data as QuestCatalog;
export const defaultQuestConfig = { physicalWeight: 0.5, contextDays: 3, taskDays: 7, pairDays: 30 };
export type QuestConfig = typeof defaultQuestConfig;
export const emptyQuestState = (): QuestState => ({ version: 1, instances: [], favorites: [], views: [] });
export function questKey(quest: QuestSnapshot) {
  return quest.type === "physical" ? `physical:${quest.contextId}:${quest.taskId}` : `mental:${quest.taskId}`;
}
// Compare civil dates, without treating a day as 24 elapsed hours (DST-safe).
export function calendarDayNumber(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}
export function cooling(claimedDate: string, today: string, days: number) {
  return calendarDayNumber(today) - calendarDayNumber(claimedDate) < days;
}
export function matchesTrigger(task: QuestSnapshot, trigger: Trigger) {
  if (trigger.state === "Walking") {
    return task.walkingSafe === true && (task.executionState === "Walking" || task.executionState === "Both");
  }
  return task.executionState === "Stationary" || task.executionState === "Both";
}
export function canRecommend(quest: QuestSnapshot, state: QuestState, today: string, config = defaultQuestConfig) {
  const key = questKey(quest);
  return !state.instances.some((instance) => {
    const old = instance.quest;
    if (instance.status === "pending" && questKey(old) === key) return true;
    if (old.type !== quest.type) return false;
    if (old.taskId === quest.taskId && cooling(instance.claimedDate, today, config.taskDays)) return true;
    if (quest.type === "physical") {
      if (old.contextId === quest.contextId && cooling(instance.claimedDate, today, config.contextDays)) return true;
      if (questKey(old) === key && cooling(instance.claimedDate, today, config.pairDays)) return true;
    }
    return false;
  });
}
export function composeQuest(quest: QuestSnapshot) {
  if (quest.type === "mental" || !quest.trigger) return quest.content;
  return `${quest.trigger.text.replace(/[，。！？、；：,.!?;:\s]+$/u, "")}，${quest.content}`;
}
export function recommendQuest(
  state: QuestState,
  now = new Date(),
  random: () => number = Math.random,
  catalog = rechargeCatalog,
  config = defaultQuestConfig,
  previousKey?: string
): QuestSnapshot | null {
  const today = localDateString(now);
  const seen = new Set(state.views.filter((view) => view.date === today).map((view) => view.key));
  const choose = <T,>(values: T[]): T => values[Math.min(values.length - 1, Math.max(0, Math.floor(random() * values.length)))];
  // Build finite eligible pools first, keeping Context -> timing -> task selection uniform.
  const physical = catalog.contexts.map((context) => ({
    context,
    triggers: context.triggers.map((trigger) => ({
      trigger,
      quests: catalog.physical.filter((task) => task.taskId && task.name && task.content && matchesTrigger(task, trigger))
        .map((task): QuestSnapshot => ({ ...task, contextId: context.contextId, contextName: context.name, trigger }))
        .filter((quest) => canRecommend(quest, state, today, config))
    })).filter((entry) => entry.quests.length)
  })).filter((entry) => entry.triggers.length);
  const mental = catalog.mental.filter((task) => task.taskId && task.name && task.content && canRecommend(task, state, today, config));
  for (const allowSeen of [false, true]) {
    const eligible = (quest: QuestSnapshot) => (allowSeen || !seen.has(questKey(quest))) && questKey(quest) !== previousKey;
    const contexts = physical.map((entry) => ({ ...entry, triggers: entry.triggers.map((timing) => ({ ...timing, quests: timing.quests.filter(eligible) })).filter((timing) => timing.quests.length) })).filter((entry) => entry.triggers.length);
    const minds = mental.filter(eligible);
    if (!contexts.length && !minds.length) continue;
    const usePhysical = contexts.length > 0 && (!minds.length || random() < config.physicalWeight);
    return usePhysical ? choose(choose(choose(contexts).triggers).quests) : choose(minds);
  }
  // A single remaining candidate may be re-opened after browsing exhaustion.
  if (previousKey) return recommendQuest(state, now, random, catalog, config);
  return null;
}
