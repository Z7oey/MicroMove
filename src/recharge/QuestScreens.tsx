import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Heart, RefreshCw, Zap } from "lucide-react";
import { localDateString } from "../utils";
import { composeQuest, questKey, recommendQuest } from "./engine";
import { claimQuest, completeQuest, loadQuestState, recordQuestView, removeQuest, toggleQuestFavorite } from "./storage";
import type { QuestRoute, QuestSnapshot, QuestState } from "./types";

export function RechargeBattery({ className = "" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 48 64" fill="none" role="img" aria-label="黄色半格电池">
    <path d="M17 10V5h14v5M39 17v37a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5h22a5 5 0 0 1 5 5Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
    <rect x="11" y="35" width="24" height="20" rx="2" fill="#F3D75F" />
    <path d="m38 6 3-4m1 11 4-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}
function QuestCard({ quest, favorite, onFavorite }: { quest: QuestSnapshot; favorite: boolean; onFavorite: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [quest.image]);
  return <article className="quest-card">
    <div className="flex items-center justify-between gap-3">
      <span className="quest-type"><Zap size={15} />{quest.type === "physical" ? "身体回电" : "精神回电"}</span>
      <button className={`quest-heart ${favorite ? "is-favorite" : ""}`} aria-label={favorite ? "取消收藏任务" : "收藏任务"} aria-pressed={favorite} onClick={onFavorite} type="button"><Heart size={23} fill={favorite ? "currentColor" : "none"} /></button>
    </div>
    <h2 className="mt-6 text-3xl font-semibold leading-snug">{quest.name}</h2>
    <p className="mt-5 whitespace-pre-line text-lg leading-9">{composeQuest(quest)}</p>
    {quest.image && !imageFailed && <img className="mt-5 max-h-60 w-full rounded-2xl object-contain" src={quest.image} alt={quest.name} onError={() => setImageFailed(true)} />}
    {quest.rechargeNote && <aside className="quest-note"><p className="font-semibold text-[#496c48]">Mimo说</p><p className="mt-2 leading-7">{quest.rechargeNote}</p></aside>}
  </article>;
}
export function QuestScreens({ state, route, onRoute, onState, onBack }: {
  state: QuestState; route: QuestRoute; onRoute: (route: QuestRoute) => void;
  onState: (state: QuestState) => void; onBack: () => void;
}) {
  const [recommendation, setRecommendation] = useState<QuestSnapshot | null>(null);
  const [error, setError] = useState("");
  const [startedId, setStartedId] = useState<string | null>(null);
  const recommendationInitialized = useRef(false);
  const tasksReturnRoute = useRef<QuestRoute | null>(null);
  function transact(action: () => void) {
    try { action(); setError(""); } catch (error) { setError(error instanceof Error && error.message === "任务推荐已更新，请换一个再试。" ? error.message : "暂时无法保存，请检查此设备的存储空间后再试。"); }
  }
  function refresh() {
    transact(() => {
      const quest = recommendQuest(loadQuestState(), new Date(), Math.random, undefined, undefined, recommendation ? questKey(recommendation) : undefined);
      if (quest) onState(recordQuestView(quest));
      setRecommendation(quest);
    });
  }
  useEffect(() => {
    if (route.name === "recommend" && !recommendationInitialized.current) {
      recommendationInitialized.current = true;
      refresh();
    }
  }, [route.name]);
  function favorite(quest: QuestSnapshot) { transact(() => onState(toggleQuestFavorite(quest))); }
  function openTasks() { tasksReturnRoute.current = route; onRoute({ name: "tasks", tab: "pending" }); }
  function claim(quest: QuestSnapshot, source: "random" | "favorite") {
    transact(() => {
      const result = claimQuest(quest, source);
      onState(result.state);
      onRoute({ name: "detail", instanceId: result.instance.instanceId, back: source === "random" ? "recommend" : "tasks", tab: source === "random" ? "pending" : "favorites" });
      setStartedId(null);
    });
  }
  function returnToRecommendation() {
    recommendationInitialized.current = false;
    setRecommendation(null);
    onRoute({ name: "recommend" });
  }
  const favoriteButton = (quest: QuestSnapshot) => state.favorites.some((item) => item.key === questKey(quest));
  const back = () => {
    if (route.name === "detail") {
      if (route.back === "tasks") onRoute({ name: "tasks", tab: route.tab });
      else returnToRecommendation();
    } else if (route.name === "tasks" && tasksReturnRoute.current) {
      const previous = tasksReturnRoute.current;
      tasksReturnRoute.current = null;
      onRoute(previous);
    }
    else if (route.name === "tasks") onBack();
    else onBack();
  };
  const title = route.name === "tasks" ? "我的任务" : "回电任务";
  return <div className="animate-rise quest-page">
    <header className="quest-header"><button type="button" aria-label="返回" className="quest-icon" onClick={back}><ArrowLeft size={21} /></button><h1 className="text-lg font-semibold">{title}</h1>{route.name !== "tasks" ? <button type="button" className="quest-link" onClick={openTasks}>我的任务</button> : <span className="w-16" />}</header>
    {error && <p role="alert" className="rounded-2xl bg-sun/30 p-4 text-sm">{error}</p>}
    {route.name === "recommend" && <>
      <p className="mb-6 text-sm leading-7 text-muted">在日常中，发现一点回电的小机会。</p>
      {recommendation ? <>
        <QuestCard quest={recommendation} favorite={favoriteButton(recommendation)} onFavorite={() => favorite(recommendation)} />
        <div className="quest-actions"><button type="button" className="quest-primary" onClick={() => claim(recommendation, "random")}>领取任务 <ArrowRight size={18} /></button><button type="button" className="quest-secondary" onClick={refresh}><RefreshCw size={17} />换一个</button></div>
      </> : <section className="quest-empty"><RechargeBattery className="mx-auto h-20 w-16 text-leaf" /><p className="mt-5 leading-7">暂时没有新的回电任务，晚一点再来吧</p><button type="button" className="quest-link mt-5" onClick={() => { tasksReturnRoute.current = route; onRoute({ name: "tasks", tab: "favorites" }); }}>看看收藏</button><button type="button" className="quest-secondary mt-5 w-full" onClick={refresh}>再看看</button></section>}
    </>}
    {route.name === "detail" && (() => {
      const instance = state.instances.find((item) => item.instanceId === route.instanceId);
      if (!instance) return <p className="quest-empty">暂时找不到这条任务。<button className="quest-link" type="button" onClick={openTasks}>返回我的任务</button></p>;
      return <>
        <p className="mb-5 text-sm leading-7 text-muted">{instance.status === "pending" ? "已领取 · 合适的时候，再轻轻开始。" : instance.status === "completed" ? `${instance.completedDate} · 已回电` : "已移除"}</p>
        {instance.status === "completed" && <div className="quest-feedback" role="status"><Check size={24} /><p>又给自己回了一点电！</p></div>}
        <QuestCard quest={instance.quest} favorite={favoriteButton(instance.quest)} onFavorite={() => favorite(instance.quest)} />
        {instance.status === "pending" && <div className="quest-actions">
          {startedId !== instance.instanceId && <button className="quest-secondary" type="button" onClick={() => setStartedId(instance.instanceId)}>现在开始</button>}
          {startedId === instance.instanceId && <p role="status" className="text-center text-sm leading-7 text-muted">{instance.quest.type === "physical" ? "等场景出现，或在安全合适的时候完成；不方便就换一个。" : "给自己一点时间，完成后再回来确认。"}</p>}
          <button className="quest-primary" type="button" onClick={() => transact(() => onState(completeQuest(instance.instanceId)))}>我完成啦 <Check size={18} /></button>
          <button className="quest-link py-3" type="button" onClick={() => transact(() => { onState(removeQuest(instance.instanceId)); onRoute({ name: "tasks", tab: "pending" }); })}>移除任务</button>
        </div>}
        {instance.status !== "pending" && <button type="button" className="quest-primary mt-6 w-full" onClick={returnToRecommendation}>继续领取</button>}
      </>;
    })()}
    {route.name === "tasks" && <>
      <div className="quest-tabs" role="tablist" aria-label="任务分类">{([['pending', '待完成'], ['completed', '已完成'], ['favorites', '收藏']] as const).map(([tab, label]) => <button role="tab" aria-selected={route.tab === tab} type="button" className={route.tab === tab ? "selected" : ""} key={tab} onClick={() => onRoute({ name: "tasks", tab })}>{label}</button>)}</div>
      {route.tab === "favorites" ? <div className="space-y-5">{state.favorites.length ? state.favorites.map((item) => <section key={item.key}>
        <QuestCard quest={item.quest} favorite onFavorite={() => favorite(item.quest)} /><button type="button" className="quest-secondary mt-3 w-full" onClick={() => claim(item.quest, "favorite")}>重新执行</button>
      </section>) : <p className="quest-empty">喜欢的小任务，可以随时收藏在这里。</p>}</div> : (() => {
        const instances = state.instances.filter((item) => item.status === route.tab).sort((a, b) => (b.completedAt ?? b.claimedAt).localeCompare(a.completedAt ?? a.claimedAt));
        let previousDate = "";
        return <div className="space-y-4">{instances.length ? instances.map((instance) => {
          const date = route.tab === "completed" ? instance.completedDate! : instance.claimedDate;
          const showDate = date !== previousDate;
          previousDate = date;
          return <div key={instance.instanceId}>
            {showDate && <h2 className="mb-3 mt-5 text-sm font-semibold text-muted">{date === localDateString() ? "今天" : date}{route.tab === "completed" ? "完成" : "领取"}</h2>}
            <article className="quest-list-card"><div className="flex items-start justify-between gap-3"><button type="button" className="flex-1 text-left" onClick={() => { setStartedId(null); onRoute({ name: "detail", instanceId: instance.instanceId, back: "tasks", tab: route.tab }); }}><span className="text-xs text-[#496c48]">{instance.quest.type === "physical" ? "身体回电" : "精神回电"}</span><h3 className="mt-2 text-xl font-semibold">{instance.quest.name}</h3><p className="mt-3 whitespace-pre-line text-sm leading-7 text-muted">{composeQuest(instance.quest)}</p><span className="quest-link mt-3 inline-block">查看任务 →</span></button><button className={`quest-heart ${favoriteButton(instance.quest) ? "is-favorite" : ""}`} aria-label={favoriteButton(instance.quest) ? "取消收藏任务" : "收藏任务"} aria-pressed={favoriteButton(instance.quest)} type="button" onClick={() => favorite(instance.quest)}><Heart size={21} fill={favoriteButton(instance.quest) ? "currentColor" : "none"} /></button></div>
            {route.tab === "pending" && <div className="mt-4 flex gap-3"><button type="button" className="quest-secondary flex-1" onClick={() => transact(() => { onState(completeQuest(instance.instanceId)); onRoute({ name: "detail", instanceId: instance.instanceId, back: "tasks", tab: route.tab }); })}>我完成啦</button><button type="button" className="quest-link px-2" onClick={() => transact(() => onState(removeQuest(instance.instanceId)))}>移除</button></div>}</article>
          </div>;
        }) : <p className="quest-empty">{route.tab === "pending" ? "这里留给想做的小任务，随时开始就好。" : "每一次回电，都值得被温柔记住。"}</p>}</div>;
      })()}
      <button type="button" className="quest-primary mt-7 w-full" onClick={returnToRecommendation}>发现回电任务 <ArrowRight size={17} /></button>
    </>}
  </div>;
}
