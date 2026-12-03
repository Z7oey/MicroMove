import { localDateString } from "../utils";
import { canRecommend, emptyQuestState, questKey } from "./engine";
import type { QuestInstance, QuestSnapshot, QuestState } from "./types";

export const QUEST_STORAGE_KEY = "microMovement.recharge.v1";
export function loadQuestState(): QuestState {
  try {
    const value = JSON.parse(window.localStorage.getItem(QUEST_STORAGE_KEY) ?? "null");
    if (value?.version === 1 && Array.isArray(value.instances) && Array.isArray(value.favorites) && Array.isArray(value.views)) return value;
  } catch { /* An unreadable new key must never modify legacy keys. */ }
  return emptyQuestState();
}
function persist(state: QuestState) {
  // Save before updating the UI, so a storage error cannot look like a successful claim.
  window.localStorage.setItem(QUEST_STORAGE_KEY, JSON.stringify(state));
  return state;
}
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function recordQuestView(quest: QuestSnapshot, now = new Date()) {
  const state = loadQuestState();
  const date = localDateString(now);
  const key = questKey(quest);
  state.views = [...state.views.filter((view) => view.date === date && view.key !== key), {
    key, type: quest.type, taskId: quest.taskId, contextId: quest.contextId, timing: quest.trigger?.timing, viewedAt: now.toISOString(), date
  }];
  return persist(state);
}
export function claimQuest(quest: QuestSnapshot, source: "random" | "favorite" = "random", now = new Date()): { state: QuestState; instance: QuestInstance } {
  const state = loadQuestState();
  const existing = state.instances.find((instance) => instance.status === "pending" && questKey(instance.quest) === questKey(quest));
  if (existing) return { state, instance: existing };
  if (source === "random" && !canRecommend(quest, state, localDateString(now))) throw new Error("任务推荐已更新，请换一个再试。");
  const instance: QuestInstance = {
    instanceId: `quest-${crypto.randomUUID()}`, quest: structuredClone(quest), claimedAt: now.toISOString(),
    claimedDate: localDateString(now), claimedTimezone: timezone(), status: "pending", source
  };
  state.instances.unshift(instance);
  return { state: persist(state), instance };
}
export function completeQuest(instanceId: string, now = new Date()) {
  const state = loadQuestState();
  const instance = state.instances.find((item) => item.instanceId === instanceId);
  if (instance?.status === "pending") {
    instance.status = "completed";
    instance.completedAt = now.toISOString();
    instance.completedDate = localDateString(now);
    instance.completedTimezone = timezone();
    persist(state);
  }
  return state;
}
export function removeQuest(instanceId: string, now = new Date()) {
  const state = loadQuestState();
  const instance = state.instances.find((item) => item.instanceId === instanceId);
  if (instance?.status === "pending") {
    instance.status = "removed";
    instance.removedAt = now.toISOString();
    persist(state);
  }
  return state;
}
export function toggleQuestFavorite(quest: QuestSnapshot, now = new Date()) {
  const state = loadQuestState();
  const key = questKey(quest);
  if (state.favorites.some((favorite) => favorite.key === key)) state.favorites = state.favorites.filter((favorite) => favorite.key !== key);
  else state.favorites.unshift({ key, quest: structuredClone(quest), savedAt: now.toISOString() });
  return persist(state);
}
