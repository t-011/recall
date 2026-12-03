import { z } from "zod";

export const calendarDate = z.iso.date().brand("CalendarDate");
export type CalendarDate = z.infer<typeof calendarDate>;

const dayMs = 86_400_000;

export function calendarDateOf(moment: Date): CalendarDate {
  return fromUtcMidnight(Date.UTC(moment.getFullYear(), moment.getMonth(), moment.getDate()));
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  return fromUtcMidnight(utcMidnight(date) + days * dayMs);
}

export function daysBetween(earlier: CalendarDate, later: CalendarDate): number {
  return Math.round((utcMidnight(later) - utcMidnight(earlier)) / dayMs);
}

function utcMidnight(date: CalendarDate): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function fromUtcMidnight(ms: number): CalendarDate {
  return calendarDate.parse(new Date(ms).toISOString().slice(0, 10));
}
