import { describe, expect, it } from 'vitest';
import { missingRequired, questionnaires } from '../src/forms/questionnaire';
import { po0100Values } from '../src/pdf/values';
import { createIncident } from '../src/organizer';

const earlier = { grounds: [], relationship: null, convicted: 'unknown' };

describe('Stay-away order with no place named', () => {
  it.each(['petition-adult', 'petition-child', 'modify'])('%s: "Still blank" lists the place', (id) => {
    const missing = missingRequired(questionnaires[id], { 'q9.stayAway': true }, earlier).map((m) => m.field.id);
    expect(missing).toContain('q9.stayAway.place');
  });

  it('does not list the place when the box is unchecked or the place is named', () => {
    const q = questionnaires['petition-adult'];
    expect(missingRequired(q, {}, earlier).map((m) => m.field.id)).not.toContain('q9.stayAway.place');
    expect(missingRequired(q, { 'q9.stayAway': true, 'q9.stayAway.place': 'work' }, earlier).map((m) => m.field.id)).not.toContain('q9.stayAway.place');
  });
});

describe('A long approximate date on the petition', () => {
  it('has a plain heading on the attachment, not the raw field id', () => {
    const incident = createIncident({ description: 'x', date: { kind: 'approximate', text: 'Some time between the end of the summer and the first cold week of the fall' } });
    const { continuable } = po0100Values({ questionnaire: questionnaires['petition-adult'], answers: {}, grounds: [], relationship: null, convicted: 'unknown', incidents: [incident] });
    expect(continuable['q8.1.date'].heading).toBe('Incident #1: date (continued)');
  });
});
