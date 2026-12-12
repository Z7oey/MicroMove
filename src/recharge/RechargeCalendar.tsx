import { useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { calendarMonthIndex, rechargeMonth } from "./calendar";

export function RechargeCalendar({ dates, now, onBack }: {
  dates: ReadonlySet<string>;
  now: Date;
  onBack: () => void;
}) {
  const currentIndex = calendarMonthIndex(now);
  const [selectedIndex, setSelectedIndex] = useState(currentIndex);
  const visibleIndex = Math.min(selectedIndex, currentIndex);
  const calendar = rechargeMonth(dates, Math.floor(visibleIndex / 12), visibleIndex % 12);
  const canGoForward = visibleIndex < currentIndex;
  return <div className="animate-rise space-y-6 pb-8">
    <header className="relative flex min-h-12 items-center justify-center">
      <button type="button" onClick={onBack} aria-label="返回" className="absolute left-0 grid h-11 w-11 place-items-center rounded-full bg-white/75 text-muted shadow-sm"><ArrowLeft size={20} /></button>
      <h1 className="text-lg font-semibold">回电日历</h1>
    </header>
    <section className="rounded-[22px] bg-white/85 p-5 shadow-soft" aria-label="累计回电天数">
      <h2 className="text-base font-semibold text-muted">累计回电</h2>
      <p className="mt-3 text-4xl font-bold text-ink">{dates.size}<span className="ml-2 text-xl">天</span></p>
    </section>
    <section className="rounded-[22px] bg-white/85 p-5 shadow-soft" aria-label="按月查看回电记录">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="上个月" className="grid h-11 w-11 place-items-center rounded-full bg-moss/55 text-leaf" onClick={() => setSelectedIndex(visibleIndex - 1)}><ChevronLeft size={21} /></button>
        <h2 className="text-base font-semibold" aria-live="polite">{calendar.label}</h2>
        <button type="button" aria-label="下个月" disabled={!canGoForward} className="grid h-11 w-11 place-items-center rounded-full bg-moss/55 text-leaf disabled:cursor-default disabled:opacity-30" onClick={() => { if (canGoForward) setSelectedIndex(visibleIndex + 1); }}><ChevronRight size={21} /></button>
      </div>
      <p className="mt-3 text-center text-sm text-muted" aria-live="polite">本月累计回电 <span className="font-semibold text-leaf">{calendar.count}</span> 天</p>
      <div className="mt-6 grid grid-cols-7 gap-2 text-center text-xs text-muted" aria-hidden="true">{["一", "二", "三", "四", "五", "六", "日"].map((day) => <span className="py-1" key={day}>{day}</span>)}</div>
      <div className="mt-2 grid grid-cols-7 gap-2">
        {calendar.cells.map((cell, index) => <span key={cell?.date ?? `empty-${index}`} aria-label={cell ? `${calendar.label}${cell.day}日${cell.completed ? "已回电" : ""}` : undefined} className={`grid aspect-square place-items-center rounded-[9px] text-sm ${cell?.completed ? "bg-leaf font-semibold text-white" : cell ? "bg-moss/55 text-muted" : "bg-transparent"}`}>{cell?.day}</span>)}
      </div>
    </section>
  </div>;
}
