import { DEMO_MODE } from '../config';
import { copy, fill, questionText, SAFETY_ANSWERS, safetyQuestions } from '../content';
import { useAppState } from '../state/AppStateProvider';
import { useVariant } from '../state/useVariant';

/**
 * The optional safety questions from the Petition Review Flags design. Each one
 * is a Yes / No / Not sure choice she can leave blank or clear. Nothing depends
 * on the answers here. They go to court staff with the petition.
 */
export function SafetyQuestions() {
  const { state, dispatch } = useAppState();
  const c = copy.safety;
  const variant = useVariant();

  return (
    <section className="safety-questions" aria-labelledby="safety-heading">
      <h2 id="safety-heading">{c.heading}</h2>
      <p>{c.intro}</p>
      {safetyQuestions.map((q) => {
        const current = state.safetyAnswers[q.id];
        return (
          <fieldset key={q.id} className="card safety-question">
            <legend>
              {questionText(q, variant)}
              {DEMO_MODE && !q.verified && <span className="badge badge-dev">{fill(c.unverified, { id: q.id })}</span>}
            </legend>
            <div className="choice-row">
              {SAFETY_ANSWERS.map((answer) => (
                <label key={answer} className="choice">
                  <input
                    type="radio"
                    name={`safety-${q.id}`}
                    value={answer}
                    checked={current === answer}
                    onChange={() => dispatch({ type: 'setSafetyAnswer', id: q.id, answer })}
                  />
                  {c.answers[answer]}
                </label>
              ))}
              {current && (
                <button
                  type="button"
                  className="btn"
                  aria-label={`${c.clear}: ${questionText(q, variant)}`}
                  onClick={(e) => {
                    // This button goes away once the answer is cleared, so keep her
                    // place by moving focus to the question's first choice.
                    e.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
                    dispatch({ type: 'setSafetyAnswer', id: q.id, answer: null });
                  }}
                >
                  {c.clear}
                </button>
              )}
            </div>
          </fieldset>
        );
      })}
    </section>
  );
}
