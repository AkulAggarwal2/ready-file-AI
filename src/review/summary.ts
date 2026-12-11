import { CHILD_ACTS, type Act, type Ground, type Relationship, type YesNoUnknown } from '../checker';
import { copy as adultCopy, copyFor, fill, questionText, safetyQuestions, type SafetyAnswer, type Variant } from '../content';
import type { Incident } from '../organizer';
import { incidentTime, inDateOrder } from '../organizer/incidentOrder';

/**
 * Splits incidents into those whose date can be placed (oldest to newest,
 * rough dates like "early March 2026" included) and the rest, like "last
 * week" or no date, which keep the order she gave.
 */
export function partitionByDate(incidents: Incident[]): { dated: Incident[]; undated: Incident[] } {
  const ordered = inDateOrder(incidents);
  return {
    dated: ordered.filter((incident) => incidentTime(incident) !== null),
    undated: ordered.filter((incident) => incidentTime(incident) === null),
  };
}

/** A date she typed as 2025-03-14, written for people: March 14, 2025. */
export function formatExactDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return value;
  // US English, so the summary reads the same on every device and matches the court's form.
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function describeDate(incident: Incident): string {
  const { date } = incident;
  if (date.kind === 'exact' && date.value) return formatExactDate(date.value);
  if (date.kind === 'approximate' && date.text.trim()) return date.text.trim();
  return adultCopy.summary.dateUnknown;
}

/** The safety questions she answered, in question order, as "question answer" lines. */
export function safetyLines(answers: Record<string, SafetyAnswer>, variant: Variant = 'adult'): string[] {
  return safetyQuestions
    .filter((q) => answers[q.id])
    .map((q) => fill(adultCopy.summary.safetyAnswer, { question: questionText(q, variant), answer: adultCopy.safety.answers[answers[q.id]] }));
}

/** How many incidents fit in question 8 of the petition (PO-0100). */
export const FORM_INCIDENT_SLOTS = 3;

/** Every act she checked, across all incidents, in the order of question 7. */
export function allActs(incidents: Incident[]): Act[] {
  return CHILD_ACTS.filter((act) => incidents.some((incident) => incident.acts.includes(act)));
}

/** What she said about the person as a whole, on the Your story step. */
export interface PersonAnswers {
  threat: string;
  askedToStop: YesNoUnknown;
  askedToStopDetail: string;
  convicted: YesNoUnknown;
}

const NO_ANSWERS: PersonAnswers = { threat: '', askedToStop: 'unknown', askedToStopDetail: '', convicted: 'unknown' };

export interface SummarySection {
  heading?: string;
  lines: string[];
  // Her own words, kept as she wrote them.
  text?: string;
}

/**
 * The summary in the order of the court's petition (PO-0100): how she knows
 * the person (question 2) after the grounds she checked (question 1), what the person did (question 7), then each
 * incident with the details question 8 asks for, oldest first like the court form.
 * Empty details are left out. Her safety answers come last.
 */
export function summarySections(
  grounds: Ground[],
  incidents: Incident[],
  story = '',
  relationship: Relationship | null = null,
  person: PersonAnswers = NO_ANSWERS,
  safetyAnswers: Record<string, SafetyAnswer> = {},
  variant: Variant = 'adult',
): SummarySection[] {
  const copy = copyFor(variant);
  const s = copy.summary;
  const header: string[] = [
    grounds.length === 0
      ? s.groundsNotSure
      : fill(s.grounds, { grounds: grounds.map((g) => copy.start.grounds[g]).join('; ') }),
  ];
  if (relationship && relationship !== 'not-sure') {
    header.push(fill(s.relationship, { relationship: (copy.start.relationships as Record<string, string>)[relationship] }));
  }
  const acts = allActs(incidents);
  if (acts.length > 0) {
    header.push(fill(s.acts, { acts: acts.map((act) => (copy.incident.acts as Record<string, string>)[act]).join('; ') }));
  }

  const sections: SummarySection[] = [{ heading: s.title, lines: header }];
  if (incidents.length === 0) {
    sections.push({ lines: [s.noIncidents] });
  } else {
    // The form has room for three incidents. The rest go on Attachment 8a.
    sections.push({
      heading: s.incidentsHeading,
      lines: incidents.length > FORM_INCIDENT_SLOTS ? [s.attachmentNote] : [],
    });
  }

  // Oldest first, so each incident has the same number as on the court form.
  inDateOrder(incidents).forEach((incident, index) => {
    const lines = [fill(s.when, { when: describeDate(incident) })];
    if (incident.place.trim()) lines.push(fill(s.place, { place: incident.place.trim() }));
    if (incident.how !== 'unknown') lines.push(fill(s.how, { how: copy.incident.how[incident.how] }));
    lines.push(s.what);
    const after: string[] = [];
    if (incident.present.trim()) after.push(fill(s.present, { present: incident.present.trim() }));
    if (incident.firsthand === 'no') after.push(s.firsthandNo);
    if (incident.feeling.trim()) after.push(fill(s.feeling, { feeling: incident.feeling.trim() }));
    if (incident.evidence.trim()) after.push(fill(s.evidence, { evidence: incident.evidence.trim() }));
    const heading = fill(index < FORM_INCIDENT_SLOTS ? s.incident : s.incidentAttachment, { n: index + 1 });
    sections.push({ heading, lines, text: incident.description.trim() });
    if (after.length > 0) sections.push({ lines: after });
  });

  if (person.threat.trim()) sections.push({ heading: s.threat, lines: [], text: person.threat.trim() });
  if (person.askedToStop !== 'unknown') {
    const answer = s.askedToStopAnswers[person.askedToStop];
    const detail = person.askedToStop === 'yes' ? person.askedToStopDetail.trim() : '';
    sections.push({ lines: [fill(s.askedToStop, { answer: detail ? `${answer}. ${detail}` : answer })] });
  }

  if (grounds.includes('sex-offense') && person.convicted === 'yes') sections.push({ lines: [s.convicted] });

  // Her own words come after the dated incidents.
  if (story.trim()) sections.push({ heading: s.story, lines: [], text: story.trim() });

  const safety = safetyLines(safetyAnswers, variant);
  if (safety.length > 0) sections.push({ heading: s.safety, lines: safety });

  return sections;
}

/** Plain-text summary she can paste into the court's e-filing form or print. */
export function buildSummary(
  grounds: Ground[],
  incidents: Incident[],
  story = '',
  relationship: Relationship | null = null,
  person: PersonAnswers = NO_ANSWERS,
  safetyAnswers: Record<string, SafetyAnswer> = {},
): string {
  return summaryText(summarySections(grounds, incidents, story, relationship, person, safetyAnswers));
}

/** The sections as plain text, one line each, with a blank line before each heading. */
export function summaryText(sections: SummarySection[]): string {
  const out: string[] = [];
  for (const section of sections) {
    // A section with no heading continues the one before it.
    if (section.heading) {
      if (out.length > 0) out.push('');
      out.push(section.heading);
    }
    out.push(...section.lines);
    if (section.text) out.push(section.text);
  }
  return out.join('\n').trim();
}
