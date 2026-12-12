export function calendarMonthIndex(date: Date) {
  return date.getFullYear() * 12 + date.getMonth();
}

export function rechargeMonth(dates: ReadonlySet<string>, year: number, month: number) {
  const first = new Date(year, month, 1);
  const normalizedYear = first.getFullYear();
  const normalizedMonth = first.getMonth();
  const prefix = `${normalizedYear}-${String(normalizedMonth + 1).padStart(2, "0")}-`;
  const days = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
  const leading = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: leading + days }, (_, index) => {
    const day = index - leading + 1;
    if (day < 1) return null;
    const date = `${prefix}${String(day).padStart(2, "0")}`;
    return { day, date, completed: dates.has(date) };
  });
  return {
    year: normalizedYear,
    month: normalizedMonth,
    label: `${normalizedYear}年${normalizedMonth + 1}月`,
    count: cells.filter((cell) => cell?.completed).length,
    cells
  };
}
