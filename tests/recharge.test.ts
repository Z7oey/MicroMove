import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { emptyQuestState, rechargeCatalog, recommendQuest, matchesTrigger, canRecommend, composeQuest, questKey, cooling } from '../src/recharge/engine';
import { claimQuest, completeQuest, loadQuestState, recordQuestView, removeQuest, toggleQuestFavorite, QUEST_STORAGE_KEY } from '../src/recharge/storage';
import { rechargeStats } from '../src/recharge/stats';
import { appendSession, loadPreferences, loadSessions, loadLikedExerciseGroups, loadSavedMovementGroups, loadReminderSettings } from '../src/storage';
import { generateSession, generateSingleExerciseSession, createCompletedSession } from '../src/session';
import { exercises, exerciseGroupExercises, libraryExerciseGroups } from '../src/data/exercises';
import { isValidCompletedSession, localDateString } from '../src/utils';
import type { QuestCatalog, QuestSnapshot, QuestState, QuestInstance } from '../src/recharge/types';
import type { Preferences, CompletedSession } from '../src/types';

const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'window', { value: { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } } });
beforeEach(() => memory.clear());
const now = new Date('2026-12-03T10:00:00+08:00');
const physical: QuestSnapshot = { ...rechargeCatalog.physical.find(t => t.taskId === 'P004')!, contextId: 'C001', contextName: '接水', trigger: rechargeCatalog.contexts.find(c => c.contextId === 'C001')!.triggers[0] };
const mental: QuestSnapshot = rechargeCatalog.mental[0];
const prefs: Preferences = { durationMin: 0.5, sessionDurationSec: 30, targetAreas: ['肩颈'], space: '小空间', intensity: '温和', updatedAt: now.toISOString() };
const session = (date = '2026-12-03', seconds = 30): CompletedSession => ({ id: `s-${date}`, source: 'home_recommendation', completedAt: `${date}T10:00:00+08:00`, date, plannedDurationSec: 30, actualCompletedSec: seconds, movementCount: 1, targetAreas: ['肩颈'], exerciseIds: ['test'] });
const claimed = (quest = physical, date = '2026-12-01', status: QuestInstance['status'] = 'removed'): QuestInstance => ({ instanceId: `${questKey(quest)}-${date}`, quest, claimedDate: date, claimedAt: `${date}T10:00:00+08:00`, claimedTimezone: 'Asia/Shanghai', source: 'random', status });

test('import keeps stable IDs and source text; excludes draft, empty context, editorial Before', () => {
  assert(!rechargeCatalog.contexts.some(c => c.contextId === 'C021'));
  assert.deepEqual(rechargeCatalog.contexts.find(c => c.contextId === 'C014')!.triggers.map(t => t.timing), ['After']);
  assert(rechargeCatalog.contexts.some(c => c.contextId === 'C023'));
  assert(!rechargeCatalog.physical.some(t => t.taskId === 'P007'));
  assert(rechargeCatalog.mental.every(t => t.taskId && t.name && t.content));
  assert.equal(physical.content, '轻轻耸肩，再慢慢放下，重复3次。');
  assert.equal(composeQuest(physical), '下次去接水的路上，轻轻耸肩，再慢慢放下，重复3次。');
});
test('walking excludes every Stationary task and risky Both; printing wait remains stationary', () => {
  for (const id of ['P001', 'P008', 'P013', 'P032', 'P002', 'P027', 'P011', 'P022', 'P028', 'P029']) assert.equal(matchesTrigger(rechargeCatalog.physical.find(t => t.taskId === id)!, physical.trigger!), false, id);
  const printing = rechargeCatalog.contexts.find(c => c.contextId === 'C009')!.triggers.find(t => t.timing === 'During')!;
  assert.equal(printing.state, 'Stationary');
  assert(matchesTrigger(rechargeCatalog.physical[0], printing));
});
test('all generated physical pairs match safely; mental has no context', () => {
  let seed = 17;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let bodies = 0;
  for (let i = 0; i < 10000; i++) {
    const quest = recommendQuest(emptyQuestState(), now, random)!;
    assert(quest);
    if (quest.type === 'physical') { bodies++; assert(quest.contextId); assert(matchesTrigger(quest, quest.trigger!)); }
    else assert.equal(quest.contextId, undefined);
  }
  assert(bodies > 4700 && bodies < 5300, `50/50 default: ${bodies}/10000`);
});
test('browse history persists, does not start cooldown, and excludes same pair across timing', () => {
  const state = recordQuestView(physical, now);
  assert.equal(loadQuestState().views.length, 1);
  assert(canRecommend(physical, state, '2026-12-03'));
  const catalog: QuestCatalog = { contexts: rechargeCatalog.contexts.filter(c => c.contextId === 'C001'), physical: [physical], mental: [mental] };
  assert.equal(recommendQuest(state, now, () => 0, catalog)!.type, 'mental');
  assert.equal(questKey({ ...physical, trigger: { ...physical.trigger!, timing: 'After' } }), questKey(physical));
});
test('exhaustion switches type, reopens seen candidates, retains safety and ends on full cooldown', () => {
  const catalog: QuestCatalog = { contexts: [], physical: [], mental: [mental] };
  const state = recordQuestView(mental, now);
  assert.equal(recommendQuest(state, now, () => 0, catalog)?.taskId, mental.taskId);
  state.instances = [claimed(mental, '2026-12-03', 'pending')];
  assert.equal(recommendQuest(state, now, () => 0, catalog), null);
  assert.equal(recommendQuest(emptyQuestState(), now, () => 0, { contexts: rechargeCatalog.contexts.filter(c => c.contextId === 'C001').map(c => ({ ...c, triggers: c.triggers.filter(t => t.state === 'Walking') })), physical: [rechargeCatalog.physical[0]], mental: [] }), null);
  assert.equal(recommendQuest(emptyQuestState(), now, () => 0, { contexts: [], physical: [], mental: [] }), null);
});
test('3/7/30 cooldown boundaries use local midnight; timing cannot bypass pair identity', () => {
  const state = emptyQuestState();
  state.instances = [claimed()];
  const otherTask = { ...physical, taskId: 'P005' };
  assert.equal(canRecommend(otherTask, state, '2026-12-03'), false);
  assert.equal(canRecommend(otherTask, state, '2026-12-04'), true);
  const otherContext = { ...physical, contextId: 'C002' };
  assert.equal(canRecommend(otherContext, state, '2026-12-07'), false);
  assert.equal(canRecommend(otherContext, state, '2026-12-08'), true);
  assert.equal(canRecommend({ ...physical, trigger: { ...physical.trigger!, timing: 'After' } }, state, '2026-12-30'), false);
  assert.equal(canRecommend(physical, state, '2026-12-31'), true);
  for (const days of [3, 7, 30]) {
    const end = new Date(2026, 11, 1 + days);
    const before = new Date(end.getTime() - 1);
    assert(cooling('2026-12-01', localDateString(before), days));
    assert(!cooling('2026-12-01', localDateString(end), days));
  }
  assert(!cooling('2026-12-31', '2027-01-07', 7));
  assert(!cooling('2028-02-28', '2028-03-01', 2));
});
test('pending remains across days and prevents duplicates even after cooldown expiry', () => {
  const first = claimQuest(physical, 'random', now);
  const later = claimQuest({ ...physical, trigger: { ...physical.trigger!, timing: 'After' } }, 'favorite', new Date('2027-02-01T10:00:00+08:00'));
  assert.equal(later.instance.instanceId, first.instance.instanceId);
  assert.equal(loadQuestState().instances.length, 1);
  assert.equal(canRecommend(physical, later.state, '2027-02-01'), false);
});
test('claim, favorite and removal do not count completion; removal retains cooldown', () => {
  toggleQuestFavorite(physical, now);
  const { instance } = claimQuest(physical, 'random', now);
  const state = removeQuest(instance.instanceId, now);
  assert.equal(state.instances[0].status, 'removed');
  assert.equal(state.favorites.length, 1);
  assert.equal(rechargeStats([], state.instances, now).days, 0);
  assert(!canRecommend(physical, state, '2026-12-04'));
  assert.throws(() => claimQuest(physical, 'random', now));
});
test('favorites preserve snapshot and exact trigger, toggle off, bypass random cooldown and retain past history', () => {
  toggleQuestFavorite(physical, now);
  const saved = loadQuestState().favorites[0].quest;
  assert.deepEqual(saved, physical);
  const first = claimQuest(saved, 'favorite', now);
  completeQuest(first.instance.instanceId, now);
  const second = claimQuest(saved, 'favorite', now);
  assert.notEqual(first.instance.instanceId, second.instance.instanceId);
  assert.equal(second.state.instances.length, 2);
  assert.equal(second.state.instances[1].status, 'completed');
  assert.equal(second.state.instances[0].status, 'pending');
  toggleQuestFavorite(saved, now);
  assert.equal(loadQuestState().favorites.length, 0);
});
test('completion is idempotent and cannot resurrect removed records or reset claim cooldown', () => {
  const { instance } = claimQuest(mental, 'random', now);
  completeQuest(instance.instanceId, now);
  const state = completeQuest(instance.instanceId, new Date('2026-12-04T10:00:00+08:00'));
  assert.equal(state.instances[0].completedDate, '2026-12-03');
  assert.equal(state.instances[0].claimedDate, '2026-12-03');
  assert.equal(rechargeStats([], state.instances, now).today.mental, 1);
  const next = claimQuest(physical, 'random', now);
  removeQuest(next.instance.instanceId, now);
  assert.equal(completeQuest(next.instance.instanceId, now).instances[0].status, 'removed');
});
for (const quest of [physical, mental]) test(`${quest.type} only completion recharges without adding workout duration`, () => {
  const { instance } = claimQuest(quest, 'random', now);
  const result = rechargeStats([], completeQuest(instance.instanceId, now).instances, now);
  assert(result.rechargedToday);
  assert.equal(result.today.stretch, 0);
  assert.equal(result.today.tasks, 1);
  assert.equal(result.total.seconds, 0);
  assert.equal(result.days, 1);
});
test('same-day stretch + both tasks union to one day; only valid practice contributes seconds', () => {
  const p = claimQuest(physical, 'random', now).instance;
  completeQuest(p.instanceId, now);
  const m = claimQuest(mental, 'random', now).instance;
  const state = completeQuest(m.instanceId, now);
  const result = rechargeStats([session(), session('2026-12-03', 10)], state.instances, now);
  assert.equal(result.days, 1);
  assert.equal(result.today.stretch, 1);
  assert.equal(result.today.tasks, 2);
  assert.equal(result.today.seconds, 30);
  assert.equal(result.total.physical, 1);
  assert.equal(result.total.mental, 1);
  assert.equal(result.streak, 1);
});
test('yesterday claim / today completion counts today; streak and calendar use unified dates', () => {
  const { instance } = claimQuest(mental, 'random', new Date('2026-12-02T23:59:59+08:00'));
  const state = completeQuest(instance.instanceId, now);
  const stats = rechargeStats([session('2026-12-02')], state.instances, now);
  assert.equal(stats.days, 2);
  assert.equal(stats.streak, 2);
  assert(stats.dates.has('2026-12-03'));
  assert.equal(stats.today.tasks, 1);
  assert.equal(stats.today.seconds, 0);
  assert.equal(rechargeStats([], state.instances, new Date('2026-12-02T22:00:00+08:00')).rechargedToday, false);
});
test('legacy preferences, favorites, groups, reminders and raw history survive all quest operations and reads', () => {
  const group = { id: 'old', name: '原动作组', exerciseIds: ['old-exercise'], durations: [30], savedAt: now.toISOString() };
  const values = { 'microMovement.preferences': prefs, 'microMovement.sessions': [session(), session('2026-12-02', 1)], likedExerciseGroupIds: { old: now.toISOString() }, 'microMovement.savedMovementGroups': [group], 'microMovement.reminderSettings': { enabled: true, times: ['11:00'] }, 'microMovement.abandonedSessions': [{ id: 'abandoned' }] };
  for (const [key, value] of Object.entries(values)) memory.set(key, JSON.stringify(value));
  const before = new Map(memory);
  const { instance } = claimQuest(mental, 'random', now);
  completeQuest(instance.instanceId, now); toggleQuestFavorite(physical, now); recordQuestView(physical, now);
  assert.equal(loadPreferences()?.sessionDurationSec, 30);
  assert.equal(loadSessions().length, 1);
  assert.deepEqual(loadLikedExerciseGroups(), values.likedExerciseGroupIds);
  assert.deepEqual(loadSavedMovementGroups(), [group]);
  assert.equal(loadReminderSettings().enabled, true);
  for (const [key, value] of before) assert.equal(memory.get(key), value, key);
  assert(memory.has(QUEST_STORAGE_KEY));
});
test('original seated and standing recommendations, temporary settings, single and paired completions remain valid', () => {
  for (const movementMode of ['seated', 'standing'] as const) {
    const plan = generateSession({ ...prefs, movementMode, space: movementMode === 'standing' ? '中空间' : '小空间' });
    assert(plan.exercises.length);
    assert(plan.exercises.every(e => e.posture.includes(movementMode === 'seated' ? '坐姿' : '站姿')));
    assert(isValidCompletedSession(createCompletedSession(plan, plan.plannedDurationSec)));
  }
  const before = structuredClone(prefs);
  generateSession({ ...prefs, sessionDurationSec: 90, space: '中空间' });
  assert.deepEqual(prefs, before);
  for (const group of libraryExerciseGroups()) {
    const plan = generateSingleExerciseSession(exerciseGroupExercises(group));
    assert(plan.exercises.length);
    const completed = createCompletedSession(plan, plan.plannedDurationSec);
    assert(isValidCompletedSession(completed), group.id);
    assert.equal(completed.source, 'exercise_library');
    if (plan.exercises.length > 1) assert.equal(isValidCompletedSession(createCompletedSession(plan, plan.exercises[0].duration, [plan.exercises[0].id])), false);
  }
});


test('appending valid practice preserves raw older records, including incomplete legacy data', () => {
  const original = [{ ...session('2026-12-01'), source: undefined }, session('2026-12-02', 1)];
  memory.set('microMovement.sessions', JSON.stringify(original));
  appendSession(session());
  const stored = JSON.parse(memory.get('microMovement.sessions')!);
  assert.deepEqual(stored.slice(1), JSON.parse(JSON.stringify(original)));
  assert.equal(loadSessions().length, 2);
});
test('no daily limit on claim or completion and snapshots survive catalog changes', () => {
  for (let i = 0; i < 60; i++) {
    const { instance } = claimQuest(mental, 'favorite', now);
    completeQuest(instance.instanceId, now);
  }
  assert.equal(loadQuestState().instances.length, 60);
  assert.equal(rechargeStats([], loadQuestState().instances, now).today.tasks, 60);
  assert.equal(rechargeStats([], loadQuestState().instances, now).days, 1);
  const snapshot = loadQuestState().instances[0].quest;
  assert.deepEqual(snapshot, mental);
});
test('civil-date cooldown expires at midnight across daylight-saving transitions', () => {
  const previousTZ = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const claim = new Date('2026-03-07T23:59:59-05:00');
    const before = new Date('2026-03-09T23:59:59-04:00');
    const after = new Date('2026-03-10T00:00:00-04:00');
    assert(cooling(localDateString(claim), localDateString(before), 3));
    assert(!cooling(localDateString(claim), localDateString(after), 3));
    assert(after.getTime() - claim.getTime() < 72 * 3600000);
  } finally { process.env.TZ = previousTZ; }
});


test('calendar counts unified local completion dates by month without duplicating recharge days', async () => {
  const { rechargeMonth } = await import('../src/recharge/calendar');
  const dates = new Set(['2026-12-01', '2026-12-01', '2026-12-03', '2026-11-07']);
  const december = rechargeMonth(dates, 2026, 11);
  assert.equal(december.count, 2);
  assert.equal(december.cells.filter(cell => cell?.completed).length, 2);
  assert.equal(rechargeMonth(dates, 2026, 10).count, 1);
  assert.equal(rechargeMonth(dates, 2026, 9).count, 0);
  assert.equal(dates.size, 3);
});
test('calendar handles leap February, Monday alignment and switching over a year boundary', async () => {
  const { rechargeMonth } = await import('../src/recharge/calendar');
  const february = rechargeMonth(new Set(['2024-02-29']), 2024, 1);
  assert.equal(february.cells.filter(Boolean).length, 29);
  assert.equal(february.cells.filter(cell => cell?.completed).length, 1);
  assert.equal(rechargeMonth(new Set(), 2026, 1).cells.filter(Boolean).length, 28);
  assert.equal(rechargeMonth(new Set(), 2026, -1).label, '2025年12月');
  assert.equal(rechargeMonth(new Set(), 2026, 12).label, '2027年1月');
  assert.equal(rechargeMonth(new Set(), 2026, 5).cells[0]?.day, 1);
});
test('long-term preferences retain five minutes and new areas on reload while preserving older values', () => {
  memory.set('microMovement.preferences', JSON.stringify({ ...prefs, sessionDurationSec: 300, durationMin: 5, targetAreas: ['手腕与前臂', '臀腿'] }));
  const loaded = loadPreferences()!;
  assert.equal(loaded.sessionDurationSec, 300);
  assert.deepEqual(loaded.targetAreas, ['手腕与前臂', '臀腿']);
  memory.set('microMovement.preferences', JSON.stringify(prefs));
  assert.deepEqual(loadPreferences(), prefs);
});


test('movement durations normalize to 10–35 seconds in 5-second steps without changing the input', async () => {
  const { movementDuration, normalizeMovements } = await import('../src/sessionDuration');
  for (const [input, expected] of [[5,10],[10,10],[15,15],[35,35],[120,35],[12,10],[33,35],[NaN,15],[Infinity,15]]) assert.equal(movementDuration(input), expected);
  const input = [{ ...exercises[0], duration: 5 }, { ...exercises[1], duration: 120 }];
  assert.deepEqual(normalizeMovements(input).map(e => e.duration), [10,35]);
  assert.deepEqual(input.map(e => e.duration), [5,120]);
});
test('single movement changes stop at both hard limits and update actual group totals', async () => {
  const { changeMovementDuration, movementTotal } = await import('../src/sessionDuration');
  let items = [{ ...exercises[0], duration: 15 }, { ...exercises[1], duration: 15 }];
  for (let i=0;i<20;i++) items = changeMovementDuration(items, items[0].id, 5);
  assert.equal(items[0].duration, 35); assert.equal(movementTotal(items),50);
  for (let i=0;i<20;i++) items = changeMovementDuration(items, items[0].id,-5);
  assert.equal(items[0].duration,10); assert.equal(movementTotal(items),25);
});
test('total duration allocation skips saturated movements and requires the whole 15-second capacity', async () => {
  const { changeGroupDuration, durationCapacity } = await import('../src/sessionDuration');
  const make = (durations: number[]) => durations.map((duration,i) => ({ ...exercises[i],duration }));
  assert.deepEqual(changeGroupDuration(make([35,15,35]),15).map(e=>e.duration),[35,30,35]);
  assert.deepEqual(changeGroupDuration(make([30,30,30]),15).map(e=>e.duration),[35,35,35]);
  for (const durations of [[35,35,35],[35,30],[35,25]]) {
    assert(durationCapacity(make(durations)).increase < 15);
    assert.deepEqual(changeGroupDuration(make(durations),15).map(e=>e.duration),durations);
  }
  assert.deepEqual(changeGroupDuration(make([15,15,15]),-15).map(e=>e.duration),[10,10,10]);
  assert.deepEqual(changeGroupDuration(make([10,15,10]),-15).map(e=>e.duration),[10,15,10]);
  assert.deepEqual(changeGroupDuration([],15),[]);
});
test('preview-to-player plan uses only normalized movement durations and their sum', async () => {
  const { normalizeSessionPlan } = await import('../src/sessionDuration');
  const original = generateSession(prefs);
  original.exercises = [{ ...exercises[0], duration: 5 }, { ...exercises[1], duration: 120 }];
  original.plannedDurationSec = 125;
  const plan = normalizeSessionPlan(original);
  assert.deepEqual(plan.exercises.map(e=>e.duration),[10,35]);
  assert.equal(plan.plannedDurationSec,45);
  assert.equal(plan.preferences.sessionDurationSec,45);
  assert.equal(plan.preferences.durationMin,.75);
  assert.equal(original.plannedDurationSec,125);
  assert.equal(original.exercises[1].duration,120);
  assert(isValidCompletedSession(createCompletedSession(plan,45)));
});
test('abandonment counts fully completed movements with edited durations without counting preparation', async () => {
  const { createAbandonedSession } = await import('../src/session');
  const plan = generateSession(prefs);
  plan.exercises=[{...exercises[0],duration:35},{...exercises[1],duration:10}];
  plan.plannedDurationSec=45;
  assert.equal(createAbandonedSession(plan,20,0,[]).completedMovementCount,0);
  assert.equal(createAbandonedSession(plan,35,1,[exercises[0].id]).completedMovementCount,1);
  assert.equal(createAbandonedSession(plan,20,0).completedMovementCount,0);
  assert.equal(createAbandonedSession(plan,35,1).completedMovementCount,1);
});


test('one playback tick is one second; five preparation and three side-switch seconds never enter actual duration', async () => {
  const { initialPlayback, advancePlayback } = await import('../src/playback');
  const plan = generateSingleExerciseSession([{...exercises[0],duration:35},{...exercises[1],duration:10}]);
  let state = initialPlayback(plan);
  for(let i=0;i<4;i++) state=advancePlayback(state,{type:'tick'},plan);
  assert.equal(state.phase,'preparation'); assert.equal(state.preparationRemainingSec,1); assert.equal(state.actualCompletedSec,0);
  state=advancePlayback(state,{type:'tick'},plan); assert.equal(state.phase,'exercise'); assert.equal(state.remainingSec,35);
  for(let i=0;i<35;i++) state=advancePlayback(state,{type:'tick'},plan);
  assert.equal(state.phase,'transition'); assert.equal(state.actualCompletedSec,35);
  for(let i=0;i<3;i++) state=advancePlayback(state,{type:'tick'},plan);
  assert.equal(state.index,1); assert.equal(state.remainingSec,10); assert.equal(state.actualCompletedSec,35);
  for(let i=0;i<10;i++) state=advancePlayback(state,{type:'tick'},plan);
  assert(state.finished); assert.equal(state.actualCompletedSec,45); assert.equal(state.completedExerciseIds.length,2);
  assert.deepEqual(advancePlayback(state,{type:'tick'},plan),state);
});
test('playback pause, skip and immediate start retain original completion conditions with pure updates', async () => {
  const { initialPlayback, advancePlayback } = await import('../src/playback');
  const plan=generateSession(prefs); plan.exercises=[{...exercises[0],duration:15},{...exercises[1],duration:15}]; plan.plannedDurationSec=30;
  const initial=initialPlayback(plan);
  let state=advancePlayback(initial,{type:'start'},plan);
  assert.equal(initial.phase,'preparation'); assert.equal(state.actualCompletedSec,0);
  state=advancePlayback(state,{type:'running',value:false},plan);
  assert.deepEqual(advancePlayback(state,{type:'tick'},plan),state);
  state=advancePlayback(state,{type:'toggle-running'},plan);
  state=advancePlayback(state,{type:'skip'},plan);
  assert.equal(state.index,1); assert.equal(state.completedExerciseIds.length,0);
  for(let i=0;i<15;i++)state=advancePlayback(state,{type:'tick'},plan);
  assert(state.finished);assert.equal(state.completedExerciseIds.length,1);assert.equal(state.actualCompletedSec,15);
  assert(!isValidCompletedSession(createCompletedSession(plan,state.actualCompletedSec,state.completedExerciseIds)));
});
