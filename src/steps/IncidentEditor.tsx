import { useState } from 'react';
import { ACTS, CHILD_ACTS, isDateInFuture, YES_NO_UNKNOWN, type Act, type Firsthand } from '../checker';
import { copyFor, fill } from '../content';
import { findLogEntries, HOW_OPTIONS, type HowItHappened, type Incident, type IncidentDate } from '../organizer';
import { parseExactDate } from '../organizer/ManualExtractor';
import { todayIso } from '../state/findings';
import { useAppState } from '../state/AppStateProvider';
import { WHEN_APPROX_ATTRIBUTE, WHEN_EXACT_ATTRIBUTE } from '../voice/formQuestions';
import { VoiceField } from '../voice/VoiceField';
import { useVariant } from '../state/useVariant';
import { ChoiceHelp, Glossed } from '../ui/Term';

/**
 * A date we can read with confidence. 03/04/2026 could be March 4 or April 3, so
 * a slash date with both numbers 12 or under (and different) is not guessed at.
 */
function readDate(typed: string): string | null {
  const slash = typed.trim().match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/);
  if (slash && +slash[1] <= 12 && +slash[2] <= 12 && slash[1] !== slash[2]) return null;
  return parseExactDate(typed);
}

/**
 * The date as she types it. A native date input drops anything but a full
 * valid date, so this is a text box: a date we can read is saved as exact; words
 * we can't read go to "About when" instead of being lost.
 */
function ExactDateInput({
  id,
  value,
  describedBy,
  invalid,
  onExact,
  onWords,
}: {
  id: string;
  value: string;
  describedBy: string | undefined;
  invalid: boolean;
  onExact: (value: string) => void;
  onWords: (text: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  const c = copyFor(useVariant()).incident;
  return (
    <>
      <p id={`${id}-hint`} className="hint">
        {c.exactHint}
      </p>
      <input
        id={id}
        type="text"
        autoComplete="off"
        aria-invalid={invalid || undefined}
        aria-describedby={[`${id}-hint`, describedBy].filter(Boolean).join(' ')}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          const iso = readDate(e.target.value);
          if (iso || e.target.value.trim() === '') onExact(iso ?? '');
        }}
        onBlur={() => {
          if (typed.trim() !== '' && !readDate(typed)) onWords(typed.trim());
        }}
      />
    </>
  );
}

const DATE_KINDS: IncidentDate['kind'][] = ['exact', 'approximate', 'unknown'];

export const dateKindId = (incidentId: string) => `${incidentId}-date-kind`;
export const descriptionId = (incidentId: string) => `${incidentId}-description`;
export const exactDateId = (incidentId: string) => `${incidentId}-date`;
export const placeId = (incidentId: string) => `${incidentId}-place`;
export const howId = (incidentId: string) => `${incidentId}-how`;
export const evidenceId = (incidentId: string) => `${incidentId}-evidence`;
export const presentId = (incidentId: string) => `${incidentId}-present`;
export const firsthandId = (incidentId: string) => `${incidentId}-firsthand`;
export const feelingId = (incidentId: string) => `${incidentId}-feeling`;
export const actId = (incidentId: string, act: Act) => `${incidentId}-act-${act}`;

function changeDateKind(date: IncidentDate, kind: IncidentDate['kind']): IncidentDate {
  if (kind === 'exact') return { kind, value: date.kind === 'exact' ? date.value : '' };
  if (kind === 'approximate') return { kind, text: date.kind === 'approximate' ? date.text : '' };
  return { kind };
}

/** The editable fields of one incident. The card around them is in IncidentCard. */
export function IncidentFields({ incident }: { incident: Incident }) {
  const { dispatch } = useAppState();
  const { id, date } = incident;
  const variant = useVariant();
  const copy = copyFor(variant);
  const c = copy.incident;
  const acts: readonly Act[] = variant === 'child' ? CHILD_ACTS : ACTS;

  const [dateMoved, setDateMoved] = useState(false);
  const [keepAsOne, setKeepAsOne] = useState(false);
  // Only offered; nothing is split unless she chooses it.
  const logEntries = keepAsOne ? null : findLogEntries(incident.description);
  const update = (changes: Partial<Incident>) => dispatch({ type: 'updateIncident', id, changes });
  const today = todayIso();
  const inFuture = isDateInFuture(date, today);
  const toggleAct = (act: Act, on: boolean) =>
    update({ acts: acts.filter((a) => (a === act ? on : incident.acts.includes(a))) });

  // On a wide screen, the short fields sit two to a row (.field-pair), so an
  // open incident takes less scrolling.
  return (
    <>
      <div className="field-pair">
        <div>
          <label htmlFor={dateKindId(id)}>{c.dateLabel}</label>
          <select
            id={dateKindId(id)}
            // By voice, a spoken date ("March 3, 2026" or "last week") goes straight into the right box.
            {...{ [WHEN_EXACT_ATTRIBUTE]: exactDateId(id), [WHEN_APPROX_ATTRIBUTE]: `${id}-approx` }}
            value={date.kind}
            onChange={(e) => {
              setDateMoved(false);
              update({ date: changeDateKind(date, e.target.value as IncidentDate['kind']) });
            }}
          >
            {DATE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {c.dateKinds[kind]}
              </option>
            ))}
          </select>

          {date.kind === 'exact' && (
            <>
              <label htmlFor={exactDateId(id)}>{c.exactLabel}</label>
              <ExactDateInput
                id={exactDateId(id)}
                value={date.value}
                invalid={inFuture}
                describedBy={inFuture ? `${id}-date-future` : undefined}
                onExact={(value) => update({ date: { kind: 'exact', value } })}
                onWords={(text) => {
                  setDateMoved(true);
                  update({ date: { kind: 'approximate', text } });
                }}
              />
              {inFuture && (
                <p id={`${id}-date-future`} className="hint field-warning">
                  {c.futureHint}
                </p>
              )}
            </>
          )}
          {date.kind === 'approximate' && (
            <>
              <label htmlFor={`${id}-approx`}>{c.approximateLabel}</label>
              <p id={`${id}-approx-hint`} className="hint">
                {c.approximateHint}
              </p>
              <VoiceField
                fieldId={`${id}-approx`}
                label={c.approximateLabel}
                hint={c.approximateHint}
                value={date.text}
                onChange={(text) => update({ date: { kind: 'approximate', text } })}
                oneLine
              >
                <input
                  id={`${id}-approx`}
                  type="text"
                  autoComplete="off"
                  aria-describedby={`${id}-approx-hint`}
                  value={date.text}
                  onChange={(e) => update({ date: { kind: 'approximate', text: e.target.value } })}
                />
              </VoiceField>
              {dateMoved && <p className="hint">{c.dateMovedNote}</p>}
            </>
          )}
        </div>

        <div>
          <label htmlFor={placeId(id)}>{c.placeLabel}</label>
          <p id={`${id}-place-hint`} className="hint">
            {c.placeHint}
          </p>
          <VoiceField
            fieldId={placeId(id)}
            label={c.placeLabel}
            hint={c.placeHint}
            value={incident.place}
            onChange={(place) => update({ place })}
            oneLine
          >
            <input
              id={placeId(id)}
              type="text"
              autoComplete="off"
              aria-describedby={`${id}-place-hint`}
              value={incident.place}
              onChange={(e) => update({ place: e.target.value })}
            />
          </VoiceField>
        </div>
      </div>

      <label htmlFor={howId(id)}>{c.howLabel}</label>
      <select id={howId(id)} value={incident.how} onChange={(e) => update({ how: e.target.value as HowItHappened })}>
        {HOW_OPTIONS.map((how) => (
          <option key={how} value={how}>
            {c.how[how]}
          </option>
        ))}
      </select>

      <label htmlFor={descriptionId(id)}>{c.descriptionLabel}</label>
      <VoiceField
        fieldId={descriptionId(id)}
        label={c.descriptionLabel}
        value={incident.description}
        onChange={(description) => update({ description })}
      >
        <textarea
          id={descriptionId(id)}
          rows={5}
          value={incident.description}
          onChange={(e) => update({ description: e.target.value })}
        />
      </VoiceField>
      {logEntries && (
        <div className="callout" role="group" aria-label={fill(c.logSplit.note, { n: logEntries.length })}>
          <p>
            <strong>{fill(c.logSplit.note, { n: logEntries.length })}</strong>
          </p>
          <p>{c.logSplit.detail}</p>
          <div className="button-row equal">
            <button
              type="button"
              className="btn"
              onClick={() => dispatch({ type: 'splitIncident', id, entries: logEntries })}
            >
              {fill(c.logSplit.split, { n: logEntries.length })}
            </button>
            <button type="button" className="btn" onClick={() => setKeepAsOne(true)}>
              {c.logSplit.keep}
            </button>
          </div>
        </div>
      )}

      <fieldset aria-describedby={`${id}-acts-hint`}>
        <legend>{c.actsLegend}</legend>
        <p id={`${id}-acts-hint`} className="hint">
          {c.actsHint}
        </p>
        <div className="act-grid">
          {acts.map((act) => (
            <ChoiceHelp key={act} text={(c.acts as Record<string, string>)[act]}>
              <label className="choice">
                <input
                  id={actId(id, act)}
                  type="checkbox"
                  checked={incident.acts.includes(act)}
                  onChange={(e) => toggleAct(act, e.target.checked)}
                />
                {(c.acts as Record<string, string>)[act]}
              </label>
            </ChoiceHelp>
          ))}
        </div>
      </fieldset>

      <div className="field-pair">
        <div>
          <label htmlFor={presentId(id)}>{c.presentLabel}</label>
          <p id={`${id}-present-hint`} className="hint">
            {incident.how === 'online' || incident.how === 'phone-or-text' ? c.presentHintRemote : c.presentHint}
          </p>
          <VoiceField
            fieldId={presentId(id)}
            label={c.presentLabel}
            hint={c.presentHint}
            value={incident.present}
            onChange={(present) => update({ present })}
          >
            <textarea
              id={presentId(id)}
              rows={2}
              aria-describedby={`${id}-present-hint`}
              value={incident.present}
              onChange={(e) => update({ present: e.target.value })}
            />
          </VoiceField>
        </div>

        <div>
          <label htmlFor={firsthandId(id)}>{c.firsthandLabel}</label>
          <select
            id={firsthandId(id)}
            aria-describedby={incident.firsthand === 'no' ? `${id}-firsthand-note` : undefined}
            value={incident.firsthand}
            onChange={(e) => update({ firsthand: e.target.value as Firsthand })}
          >
            {YES_NO_UNKNOWN.map((value) => (
              <option key={value} value={value}>
                {c.firsthandOptions[value]}
              </option>
            ))}
          </select>
          {incident.firsthand === 'no' && (
            <p id={`${id}-firsthand-note`} className="hint field-warning">
              <Glossed text={c.firsthandNote} />
            </p>
          )}
        </div>
      </div>

      <label htmlFor={feelingId(id)}>{c.feelingLabel}</label>
      <p id={`${id}-feeling-hint`} className="hint">
        {c.feelingHint}
      </p>
      <VoiceField
        fieldId={feelingId(id)}
        label={c.feelingLabel}
        hint={c.feelingHint}
        value={incident.feeling}
        onChange={(feeling) => update({ feeling })}
      >
        <textarea
          id={feelingId(id)}
          rows={2}
          aria-describedby={`${id}-feeling-hint`}
          value={incident.feeling}
          onChange={(e) => update({ feeling: e.target.value })}
        />
      </VoiceField>

      <label htmlFor={evidenceId(id)}>{c.evidenceLabel}</label>
      <p id={`${id}-evidence-hint`} className="hint">
        {c.evidenceHint}
      </p>
      <VoiceField
        fieldId={evidenceId(id)}
        label={c.evidenceLabel}
        hint={c.evidenceHint}
        value={incident.evidence}
        onChange={(evidence) => update({ evidence })}
      >
        <textarea
          id={evidenceId(id)}
          rows={2}
          aria-describedby={`${id}-evidence-hint`}
          value={incident.evidence}
          onChange={(e) => update({ evidence: e.target.value })}
        />
      </VoiceField>
    </>
  );
}
