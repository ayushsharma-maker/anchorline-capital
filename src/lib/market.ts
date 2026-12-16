import "server-only";
import { getCalendar, getClock, type CalendarDay } from "./alpaca";

/** Current date (YYYY-MM-DD) and minutes-since-midnight in New York. */
export function nyNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = parseInt(get("hour"), 10) % 24;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: hour * 60 + parseInt(get("minute"), 10) };
}

export function addDays(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

let calCache: { at: number; days: CalendarDay[] } | null = null;

export async function tradingCalendar(): Promise<CalendarDay[]> {
  if (calCache && Date.now() - calCache.at < 6 * 3600_000) return calCache.days;
  const today = nyNow().date;
  const days = await getCalendar(addDays(today, -40), addDays(today, 40));
  calCache = { at: Date.now(), days };
  return days;
}

/** The trading day that is `n` trading days after `date` (n=0 → date itself if it is a trading day). */
export async function nthTradingDay(date: string, n: number): Promise<string> {
  const days = (await tradingCalendar()).map((d) => d.date);
  let idx = days.findIndex((d) => d >= date);
  if (idx < 0) return addDays(date, n);
  idx += n;
  return days[Math.min(idx, days.length - 1)];
}

export async function isTradingDay(date: string) {
  return (await tradingCalendar()).some((d) => d.date === date);
}

/** Number of trading days from a to b inclusive. */
export async function tradingDaysBetween(a: string, b: string) {
  return (await tradingCalendar()).filter((d) => d.date >= a && d.date <= b).length;
}

export async function previousTradingDay(date: string) {
  const days = (await tradingCalendar()).map((d) => d.date).filter((d) => d < date);
  return days[days.length - 1] ?? addDays(date, -1);
}

export type MarketState = {
  isOpen: boolean;
  nyDate: string;
  nyMinutes: number;
  isTradingDay: boolean;
  closeMinutes: number; // today's close in NY minutes (e.g. 960 = 16:00, 780 for early close)
  minutesToClose: number;
  nextOpen: string;
  nextClose: string;
};

export async function marketState(): Promise<MarketState> {
  const [clock, cal] = await Promise.all([getClock(), tradingCalendar()]);
  const { date, minutes } = nyNow();
  const today = cal.find((d) => d.date === date);
  const [ch, cm] = (today?.close ?? "16:00").split(":").map((x) => parseInt(x, 10));
  const closeMinutes = ch * 60 + cm;
  return {
    isOpen: clock.is_open,
    nyDate: date,
    nyMinutes: minutes,
    isTradingDay: Boolean(today),
    closeMinutes,
    minutesToClose: closeMinutes - minutes,
    nextOpen: clock.next_open,
    nextClose: clock.next_close,
  };
}
