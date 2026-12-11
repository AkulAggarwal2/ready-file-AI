import { IDLE_TIMEOUT_MS } from '../config';
import { copy, fill } from '../content';
import { Glossed } from '../ui/Term';

/** The shared-device note, shown before she types anything sensitive. */
export function SafetyNote() {
  return (
    <section className="callout" aria-labelledby="safety-heading">
      <h2 id="safety-heading">{copy.start.safetyHeading}</h2>
      <p>
        <Glossed text={fill(copy.start.safetyNote, { minutes: IDLE_TIMEOUT_MS / 60000 })} />
      </p>
    </section>
  );
}
