import { describe, expect, it } from 'vitest';
import { createIncident, inDateOrder, type IncidentDate } from '../src/organizer';
import { partitionByDate, summarySections } from '../src/review/summary';
import { po0100Values, type PacketInput } from '../src/pdf/values';
import { questionnaires } from '../src/forms/questionnaire';

const make = (label: string, date: IncidentDate) => createIncident({ description: label, date });
const labels = (list: { description: string }[]) => list.map((i) => i.description);

// Typed in the order Lena remembered them, not the order they happened.
const march14 = make('March 14', { kind: 'exact', value: '2026-03-14' });
const january = make('January', { kind: 'approximate', text: 'in january 2026' });
const february = make('February', { kind: 'approximate', text: 'February 2026' });
const earlyMarch = make('early March', { kind: 'approximate', text: 'early March 2026' });
const entered = [march14, january, february, earlyMarch];
const oldestFirst = ['January', 'February', 'early March', 'March 14'];

describe('inDateOrder', () => {
  it('puts exact and approximate dates in one oldest-first order', () => {
    expect(labels(inDateOrder(entered))).toEqual(oldestFirst);
  });

  it('places seasons, years and numeric dates, and "early" before "late" in a month', () => {
    const list = [
      make('late May', { kind: 'approximate', text: 'late May 2026' }),
      make('winter 2025', { kind: 'approximate', text: 'winter 2025' }),
      make('5/12/2026', { kind: 'approximate', text: '5/12/2026' }),
      make('early May', { kind: 'approximate', text: 'early May 2026' }),
      make('2024', { kind: 'approximate', text: '2024' }),
    ];
    expect(labels(inDateOrder(list))).toEqual(['2024', 'winter 2025', 'early May', '5/12/2026', 'late May']);
  });

  it('puts incidents it cannot place last, in the order she gave', () => {
    const vague = make('last week', { kind: 'approximate', text: 'last week' });
    const unknown = make('unknown', { kind: 'unknown' });
    expect(labels(inDateOrder([vague, march14, unknown, january]))).toEqual(['January', 'March 14', 'last week', 'unknown']);
  });

  it('keeps her order for the same day and does not change her list', () => {
    const a = make('a', { kind: 'exact', value: '2026-03-14' });
    const b = make('b', { kind: 'exact', value: '2026-03-14' });
    const copy = [...entered];
    expect(labels(inDateOrder([b, a]))).toEqual(['b', 'a']);
    inDateOrder(copy);
    expect(copy).toEqual(entered);
  });
});

describe('the summary and the court form use that order', () => {
  it('Review timeline lists the placeable dates oldest first, ahead of the rest', () => {
    const vague = make('last week', { kind: 'approximate', text: 'last week' });
    const { dated, undated } = partitionByDate([...entered, vague]);
    expect(labels(dated)).toEqual(oldestFirst);
    expect(labels(undated)).toEqual(['last week']);
  });

  it('numbers the Review summary incidents oldest first', () => {
    const sections = summarySections(['stalking'], entered);
    const whens = sections.map((s) => s.lines[0]).filter((line) => line?.startsWith('Date of incident'));
    expect(whens).toEqual([
      'Date of incident: in january 2026',
      'Date of incident: February 2026',
      'Date of incident: early March 2026',
      'Date of incident: March 14, 2026',
    ]);
  });

  it('fills PO-0100 question 8 oldest first, so the earliest ones take the form slots', () => {
    const input = {
      questionnaire: questionnaires['petition-adult'],
      answers: {},
      grounds: ['stalking'],
      relationship: null,
      convicted: 'unknown',
      incidents: entered,
    } as PacketInput;
    const { values, attachments } = po0100Values(input);
    expect([values['q8.1.description'], values['q8.2.description'], values['q8.3.description']]).toEqual(['January', 'February', 'early March']);
    const blocks = attachments.find((a) => a.label === '8a')!.blocks;
    expect(blocks[0].text).toContain('03/14/2026');
  });
});
