import { useState, type FormEvent } from 'react';
import { copy, fill } from '../content';
import { courtForm } from '../forms';
import { routeState, routing, type RouteOutcome } from '../forms/routing';
import { useAppState } from '../state/AppStateProvider';
import { StepHeading } from '../ui/StepHeading';
import { ChoiceHelp, Glossed } from '../ui/Term';
import { ASK_ATTRIBUTE, AUTO_SUBMIT_ATTRIBUTE } from '../voice/formQuestions';
import { HandsFreeOffer } from '../voice/HandsFree';

/**
 * Asks who the order is for and what she is trying to do, one question at a
 * time, until it reaches the court forms that fit (content/routing.json).
 */
export function RouteStep() {
  const { state } = useAppState();
  const where = routeState(state.route);
  // Keyed by question, so each new question starts unpicked and its heading takes focus.
  return (
    <div>
      {'node' in where ? (
        <RouteQuestion key={`${state.route.length}-${where.node}`} nodeId={where.node} />
      ) : (
        <RouteResult key={where.outcome} outcome={routing.outcomes[where.outcome]} />
      )}
    </div>
  );
}

function RouteQuestion({ nodeId }: { nodeId: string }) {
  const { state, dispatch } = useAppState();
  const node = routing.nodes[nodeId];
  const [picked, setPicked] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  const c = copy.route;
  const note = node.options.find((o) => o.id === picked)?.note;
  const legendId = `route-${nodeId}-legend`;

  function next(event: FormEvent) {
    event.preventDefault();
    if (!picked) {
      setShowError(true);
      return;
    }
    dispatch({ type: 'routeAnswer', answer: { node: nodeId, option: picked } });
  }

  return (
    // By voice, picking an answer presses Continue too.
    <form onSubmit={next} autoComplete="off" {...{ [AUTO_SUBMIT_ATTRIBUTE]: '' }}>
      <p className="eyebrow">{fill(c.questionNumber, { n: state.route.length + 1 })}</p>
      <StepHeading>{c.heading}</StepHeading>
      {state.route.length === 0 && (
        <p>
          <Glossed text={c.intro} />
        </p>
      )}
      {/* On the very first screen, so someone who can't use a mouse finds it first. */}
      {state.route.length === 0 && <HandsFreeOffer />}

      <fieldset aria-labelledby={legendId} aria-describedby={node.hint ? `route-${nodeId}-hint` : undefined}>
        <legend id={legendId}>
          <Glossed text={node.question} />
        </legend>
        {node.hint && (
          <p id={`route-${nodeId}-hint`} className="hint">
            <Glossed text={node.hint} />
          </p>
        )}
        {node.options.map((option) => (
          <ChoiceHelp key={option.id} text={option.label}>
            <label className="choice">
              <input
                type="radio"
                name={`route-${nodeId}`}
                value={option.id}
                checked={picked === option.id}
                onChange={() => {
                  setPicked(option.id);
                  setShowError(false);
                }}
              />
              {option.label}
            </label>
          </ChoiceHelp>
        ))}
      </fieldset>

      {note && (
        <div className="callout" role="status">
          <p>
            <Glossed text={note} />
          </p>
        </div>
      )}
      {showError && (
        <p className="hint" role="alert">
          {c.chooseOne}
        </p>
      )}

      <div className="button-row">
        {state.route.length > 0 && (
          <button type="button" className="btn" onClick={() => dispatch({ type: 'routeBack' })}>
            {c.back}
          </button>
        )}
        <button type="submit" className="btn btn-primary">
          {c.continue}
        </button>
      </div>
    </form>
  );
}

function RouteResult({ outcome }: { outcome: RouteOutcome }) {
  const { dispatch } = useAppState();
  const c = copy.route;
  const forms = outcome.packet.map(courtForm);

  return (
    <div>
      <StepHeading>{outcome.title}</StepHeading>
      <p>
        <Glossed text={outcome.summary} />
      </p>

      {forms.length > 0 && (
        <>
          <h2 id="route-forms-heading">{outcome.flow === 'info' ? c.formsHeadingInfo : c.formsHeading}</h2>
          <ul className="form-list" aria-labelledby="route-forms-heading">
            {forms.map((form) => (
              <li key={form.id}>
                <span className="form-number">{form.number ?? c.coverTag}</span>
                <span className="form-title">
                  <Glossed text={form.plainTitle} />
                </span>
                <span className="form-official">{form.title}</span>
                <span className="form-meta">{c.filledBy[form.filler]}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {outcome.flow === 'info' && (
        <>
          <h2 id="route-next-heading">{c.infoNextHeading}</h2>
          <p>
            <Glossed text={c.infoNext} />
          </p>
        </>
      )}

      {outcome.flow === 'petition' && (
        <p className="note">
          <Glossed text={c.petitionNext} />
        </p>
      )}

      {outcome.flow === 'form' && (
        <p className="note">
          <Glossed text={c.formNext} />
        </p>
      )}

      {outcome.flow === 'forms' && <p className="note">
          <Glossed text={c.notFilledYet} />
        </p>}

      <div className="button-row">
        <button type="button" className="btn" onClick={() => dispatch({ type: 'routeBack' })}>
          {c.back}
        </button>
        {outcome.flow === 'petition' || outcome.flow === 'form' ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => dispatch({ type: 'routeDone' })}
            {...{ [ASK_ATTRIBUTE]: copy.voice.handsFree.ask.route }}
          >
            {outcome.flow === 'petition' ? c.toPetition : c.toForm}
          </button>
        ) : (
          <StartOver />
        )}
      </div>
    </div>
  );
}

function StartOver() {
  const { dispatch } = useAppState();
  return (
    <button type="button" className="btn" onClick={() => dispatch({ type: 'routeReset' })}>
      {copy.route.startOver}
    </button>
  );
}
