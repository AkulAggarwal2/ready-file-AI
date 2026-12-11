import type { Incident } from './incident';

// One order for everywhere incidents are listed for the court: the Review
// summary and timeline and the petition PDF (question 8 and Attachment 8a).
// Oldest first, including dates she gave only roughly, like "early March 2026".
// The Incidents step keeps the order she typed, so she can edit her own list.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// A month's name or its usual short form, as a whole word ("dec" but not "decided").
const MONTH_WORD = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b/;
const SEASONS: Record<string, [number, number]> = {
  winter: [1, 2],
  spring: [3, 5],
  summer: [6, 8],
  fall: [9, 11],
  autumn: [9, 11],
};

const daysIn = (year: number, month: number) => new Date(year, month, 0).getDate();
const dayNumber = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 86_400_000;

/** A range of days, as day numbers. */
type Span = [number, number];

function monthSpan(year: number, month: number, text: string): Span {
  const last = daysIn(year, month);
  // "early", "mid" and "late" narrow the month to about a third.
  if (/\b(early|beginning|start)\b/.test(text)) return [dayNumber(year, month, 1), dayNumber(year, month, 10)];
  if (/\b(mid|middle)\b/.test(text)) return [dayNumber(year, month, 11), dayNumber(year, month, 20)];
  if (/\b(late|end)\b/.test(text)) return [dayNumber(year, month, 21), dayNumber(year, month, last)];
  return [dayNumber(year, month, 1), dayNumber(year, month, last)];
}

const validDay = (year: number, month: number, day: number) => month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);

/**
 * The days a roughly dated incident could fall on, from text like "January
 * 2026", "early March 2026", "March 3, 2026", "3/14/2026", "summer 2025" or
 * "2025". Text without a year (like "last week") can't be placed: null.
 */
export function approximateSpan(raw: string): Span | null {
  const text = raw.toLowerCase();
  const numeric = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
  if (numeric) {
    const [month, day, year] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
    if (validDay(year, month, day)) return [dayNumber(year, month, day), dayNumber(year, month, day)];
  }
  const iso = /\b(\d{4})-(\d{1,2})(?:-(\d{1,2}))?\b/.exec(text);
  if (iso) {
    const [year, month] = [Number(iso[1]), Number(iso[2])];
    if (iso[3] && validDay(year, month, Number(iso[3]))) return [dayNumber(year, month, Number(iso[3])), dayNumber(year, month, Number(iso[3]))];
    if (month >= 1 && month <= 12) return monthSpan(year, month, text);
  }
  const monthYear = /\b(\d{1,2})\/(\d{4})\b/.exec(text);
  if (monthYear && Number(monthYear[1]) >= 1 && Number(monthYear[1]) <= 12) return monthSpan(Number(monthYear[2]), Number(monthYear[1]), text);

  const yearMatch = /\b(19|20)\d{2}\b/.exec(text);
  if (!yearMatch) return null;
  const year = Number(yearMatch[0]);
  const monthMatch = MONTH_WORD.exec(text);
  if (monthMatch) {
    const month = MONTHS.indexOf(monthMatch[1].slice(0, 3)) + 1;
    // A day next to the month: "March 3", "March 3rd", "3 March".
    const after = new RegExp(`\\b${monthMatch[1]}\\.?,?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(text);
    const before = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monthMatch[1]}\\b`).exec(text);
    const day = Number(after?.[1] ?? before?.[1] ?? 0);
    if (day && validDay(year, month, day)) return [dayNumber(year, month, day), dayNumber(year, month, day)];
    return monthSpan(year, month, text);
  }
  const season = Object.keys(SEASONS).find((s) => text.includes(s));
  if (season) {
    const [from, to] = SEASONS[season];
    return [dayNumber(year, from, 1), dayNumber(year, to, daysIn(year, to))];
  }
  return [dayNumber(year, 1, 1), dayNumber(year, 12, 31)];
}

/** Where an incident falls in time: the middle of its possible days, or null if it can't be placed. */
export function incidentTime(incident: Incident): number | null {
  const { date } = incident;
  if (date.kind === 'exact') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.value.trim());
    return m ? dayNumber(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }
  if (date.kind === 'approximate') {
    const span = approximateSpan(date.text);
    return span ? (span[0] + span[1]) / 2 : null;
  }
  return null;
}

/**
 * Incidents oldest first. Those with no date, or a date
 * that can't be placed (like "last week"), follow in the order she gave.
 * Incidents on the same day keep her order.
 */
export function inDateOrder(incidents: Incident[]): Incident[] {
  const timed = incidents.map((incident, index) => ({ incident, index, time: incidentTime(incident) }));
  const placed = timed.filter((t) => t.time !== null).sort((a, b) => a.time! - b.time! || a.index - b.index);
  const rest = timed.filter((t) => t.time === null);
  return [...placed, ...rest].map((t) => t.incident);
}
