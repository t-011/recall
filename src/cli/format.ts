import { type CalendarDate, calendarDateOf, daysBetween } from "../schedule/calendar.js";

export const noBooksYet = 'No books yet. Add one with "recall ingest <file.pdf>".';

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function columns(rows: readonly (readonly string[])[], rightAligned: readonly number[] = []): string[] {
  const widths = (rows[0] ?? []).map((_, index) => Math.max(...rows.map((row) => row[index]?.length ?? 0)));
  return rows.map((row) =>
    row
      .map((cell, index) => (rightAligned.includes(index) ? cell.padStart(widths[index] ?? 0) : cell.padEnd(widths[index] ?? 0)))
      .join("  ")
      .trimEnd(),
  );
}

export function dateAndDaysAway(date: CalendarDate, now: Date): string {
  const days = daysBetween(calendarDateOf(now), date);
  if (days === 0) return `${date}, today`;
  if (days === 1) return `${date}, tomorrow`;
  if (days === -1) return `${date}, yesterday`;
  return days > 0 ? `${date}, in ${days} days` : `${date}, ${-days} days ago`;
}
