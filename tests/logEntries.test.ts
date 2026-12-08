import { describe, expect, it } from 'vitest';
import { findLogEntries } from '../src/organizer';

describe('findLogEntries', () => {
  it('finds one entry per line that starts with a date', () => {
    const entries = findLogEntries('March 3: He came to my door.\nMarch 9: He called me 20 times.\nMarch 15: He waited at my work.');
    expect(entries).toHaveLength(3);
    expect(entries?.[1].text).toBe('March 9: He called me 20 times.');
    // No year, so the date is left for her to set and the words go to "About when".
    expect(entries?.[1].date).toEqual({ kind: 'approximate', text: 'March 9' });
  });

  it('reads a full date and leaves an unclear slash date alone', () => {
    const entries = findLogEntries('2026-03-03 He came by.\n9/14/2026 He called.\n03/04/2026 He texted.');
    expect(entries?.map((e) => e.date)).toEqual([
      { kind: 'exact', value: '2026-03-03' },
      { kind: 'exact', value: '2026-09-14' },
      { kind: 'approximate', text: '03/04/2026' },
    ]);
  });

  it('keeps lines and blank-line paragraphs without a date with the entry above', () => {
    const entries = findLogEntries('Mar 3 He came by.\nHe yelled.\n\nMarch 9, 2026\nHe called.');
    expect(entries).toHaveLength(2);
    expect(entries?.[0].text).toBe('Mar 3 He came by.\nHe yelled.');
    expect(entries?.[1].date).toEqual({ kind: 'exact', value: '2026-03-09' });
  });

  it('keeps words before the first date with the first entry', () => {
    const entries = findLogEntries('Here is what happened.\nMarch 3: a\nMarch 9: b');
    expect(entries?.[0].text).toBe('Here is what happened.\nMarch 3: a');
  });

  it('offers nothing for one date, plain prose, or a month word that is not a date', () => {
    expect(findLogEntries('March 3: He came by.\nThen he left.')).toBeNull();
    expect(findLogEntries('He came by in March and again in April.')).toBeNull();
    expect(findLogEntries('May I add that he called.\nMay be more later.')).toBeNull();
    expect(findLogEntries('')).toBeNull();
  });
});
