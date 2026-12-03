export type QuestType = "physical" | "mental";
export type ExecutionState = "Stationary" | "Walking" | "Both";
export type Trigger = { timing: "Before" | "During" | "After"; text: string; state: Exclude<ExecutionState, "Both"> };
export type QuestContext = { contextId: string; name: string; triggers: Trigger[] };
export type TaskDefinition = {
  taskId: string;
  type: QuestType;
  name: string;
  content: string;
  rechargeNote: string;
  executionState?: ExecutionState;
  walkingSafe?: boolean;
  image?: string;
};
export type QuestCatalog = { contexts: QuestContext[]; physical: TaskDefinition[]; mental: TaskDefinition[] };
export type QuestSnapshot = TaskDefinition & { contextId?: string; contextName?: string; trigger?: Trigger };
export type QuestInstance = {
  instanceId: string;
  quest: QuestSnapshot;
  claimedAt: string;
  claimedDate: string;
  claimedTimezone: string;
  source: "random" | "favorite";
  status: "pending" | "completed" | "removed";
  completedAt?: string;
  completedDate?: string;
  completedTimezone?: string;
  removedAt?: string;
};
export type QuestFavorite = { key: string; quest: QuestSnapshot; savedAt: string };
export type QuestView = { key: string; type: QuestType; taskId: string; contextId?: string; timing?: Trigger["timing"]; viewedAt: string; date: string };
export type QuestState = { version: 1; instances: QuestInstance[]; favorites: QuestFavorite[]; views: QuestView[] };
export type QuestRoute =
  | { name: "recommend" }
  | { name: "tasks"; tab: "pending" | "completed" | "favorites" }
  | { name: "detail"; instanceId: string; back: "recommend" | "tasks"; tab: "pending" | "completed" | "favorites" };
