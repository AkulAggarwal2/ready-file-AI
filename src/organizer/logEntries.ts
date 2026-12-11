import type { IncidentDate } from './incident';
import { parseExactDate } from './ManualExtractor';

export interface LogEntry {
  // Her words for this time, unchanged, with the date she started it with.
  text: string;
  date: IncidentDate;
}

const MONTH = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const ORDINAL = '(?:st|nd|rd|th)?';
// A date at the very start of a line: "March 3", "3 March 2026", "3/9", "2026-03-09".
// A bare month name does not count, so "May I add..." is not read as a date.
const LINE_START_DATE = new RegExp(
  `^\\s*(?:[-*\\u2022]\\s*)?(` +
    `(?:${MONTH})\\.?\\s+\\d{1,2}${ORDINAL}(?:,?\\s+\\d{4})?` +
    `|\\d{1,2}${ORDINAL}\\s+(?:${MONTH})\\.?(?:,?\\s+\\d{4})?` +
    `|\\d{4}-\\d{2}-\\d{2}` +
    `|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?` +
  `)(?![\\w/])`,
  'i',
);

/** The date she wrote, only when it is a full date that has one reading. */
function readMarker(marker: string): IncidentDate {
  const slash = marker.match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/);
  // 03/04/2026 could be March 4 or April 3, so it is left for her to set.
  const unclear = slash && +slash[1] <= 12 && +slash[2] <= 12 && slash[1] !== slash[2];
  const exact = unclear ? null : parseExactDate(marker);
  return exact ? { kind: 'exact', value: exact } : { kind: 'approximate', text: marker };
}

/**
 * Finds the separate times in a description that is really a log: two or more
 * lines (or paragraphs) that each start with a date. A line with no date belongs
 * to the entry above it. Returns null when there is nothing to offer.
 */
export function findLogEntries(description: string): LogEntry[] | null {
  const entries: { lines: string[]; marker: string }[] = [];
  const before: string[] = [];

  for (const line of description.split(/\r?\n/)) {
    const marker = line.match(LINE_START_DATE)?.[1];
    if (marker) entries.push({ lines: [line.trim()], marker: marker.trim() });
    else if (entries.length > 0) entries[entries.length - 1].lines.push(line.trim());
    else before.push(line.trim());
  }
  if (entries.length < 2) return null;

  // Words before the first date stay with the first time rather than being dropped.
  entries[0].lines.unshift(...before);
  return entries.map(({ lines, marker }) => ({
    text: lines.join('\n').trim(),
    date: readMarker(marker),
  }));
}
