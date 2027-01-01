import type { Localized, Meta } from "../schema/schema.ts";

export interface TimePoint {
  id: string;
  value: number;
  label: Localized;
}

export interface TimeScale {
  points: TimePoint[];
  /** 期間の始まりとしての値。未定義の時点なら undefined。 */
  start(time: string): number | undefined;
  /** 期間の終わりとしての値。未定義の時点なら undefined。 */
  end(time: string): number | undefined;
}

/** 1年ごとの時点を作れる長さ。区切りを忘れた「15581231」などで画面が固まるのを防ぐ。 */
export const MAX_YEARS = 10_000;

const DATE = /^(-?\d{4,})(?:-(\d{2})(?:-(\d{2}))?)?[~?]?$/;

function ordinal(year: number, month: number, day: number): number {
  return (year * 12 + month - 1) * 31 + day - 1;
}

/** 1582年以前はユリウス暦で100年ごとの2月29日もあるので、4年に1度すべて認める。 */
function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function parseDate(time: string, edge: "start" | "end"): number | undefined {
  const match = DATE.exec(time);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : edge === "start" ? 1 : 12;
  const day = match[3] ? Number(match[3]) : edge === "start" ? 1 : 31;
  if (month < 1 || month > 12 || day < 1) return undefined;
  if (match[3] && day > daysInMonth(year, month)) return undefined;
  return ordinal(year, month, day);
}

export function createTimeScale(meta: Meta): TimeScale {
  if (meta.timeline_mode === "discrete") {
    const points = [...meta.timeline]
      .sort((a, b) => a.order - b.order)
      .map(({ id, order, label }) => ({ id, value: order, label }));
    const values = new Map(points.map((p) => [p.id, p.value]));
    return { points, start: (t) => values.get(t), end: (t) => values.get(t) };
  }

  const start = (t: string) => parseDate(t, "start");
  const end = (t: string) => parseDate(t, "end");
  const points: TimePoint[] = [];
  const year = (t: string) => Number(DATE.exec(t)?.[1]);
  const [first, last] = [start(meta.timeline.start), end(meta.timeline.end)];
  if (first === undefined || last === undefined || first > last) return { points, start, end };
  if (year(meta.timeline.end) - year(meta.timeline.start) >= MAX_YEARS) return { points, start, end };
  for (let y = year(meta.timeline.start); y <= year(meta.timeline.end); y++) {
    points.push({
      id: `${y < 0 ? "-" : ""}${String(Math.abs(y)).padStart(4, "0")}`,
      value: Math.min(ordinal(y, 12, 31), last),
      label: { ja: `${y}年`, en: String(y) },
    });
  }
  return { points, start, end };
}
