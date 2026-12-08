import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { copy, fill } from '../src/content';
import { routing } from '../src/forms/routing';
import { IDLE_TIMEOUT_MS } from '../src/config';
import { renderApp, sentence, toStart, type User } from './helpers';

// R8: the shared-device note must be visible before she types anything
// sensitive. Petitions show it on Start; a form in an existing case skips
// Start, so its first Court forms screen shows it.

const noteText = fill(copy.start.safetyNote, { minutes: IDLE_TIMEOUT_MS / 60000 });

/** The option labels that lead from the first question to each outcome. */
function pathsToOutcomes(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const queue: Array<{ node: string; labels: string[] }> = [{ node: routing.start, labels: [] }];
  while (queue.length) {
    const { node, labels } = queue.shift()!;
    for (const option of routing.nodes[node].options) {
      const next = [...labels, option.label];
      if (option.outcome) {
        if (!found.has(option.outcome)) found.set(option.outcome, next);
      } else if (option.next) {
        queue.push({ node: option.next, labels: next });
      }
    }
  }
  return found;
}

async function followPath(user: User, labels: string[]) {
  for (const label of labels) {
    await user.click(screen.getByRole('radio', { name: label }));
    await user.click(screen.getByRole('button', { name: copy.route.continue }));
  }
}

const formOutcomes = [...pathsToOutcomes()].filter(([id]) => routing.outcomes[id].flow === 'form');

describe('shared-device note on the first Court forms screen of an existing case', () => {
  it('covers every flow that skips Start', () => {
    expect(formOutcomes.length).toBeGreaterThan(5);
  });

  it.each(formOutcomes)('%s shows the note before the first field and only there', async (_id, labels) => {
    const user = renderApp();
    await followPath(user, labels);
    await user.click(screen.getByRole('button', { name: copy.route.toForm }));

    expect(screen.getByRole('heading', { level: 2, name: copy.start.safetyHeading })).toBeInTheDocument();
    const note = screen.getByText(sentence(noteText));
    const firstField = screen.getAllByRole('textbox')[0] ?? screen.getAllByRole('radio')[0];
    expect(note.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole('button', { name: copy.forms.next }));
    expect(screen.queryByRole('heading', { level: 2, name: copy.start.safetyHeading })).toBeNull();
  });

  it('a new petition still shows the note once, on Start', async () => {
    const user = renderApp();
    await toStart(user);
    expect(screen.getAllByRole('heading', { level: 2, name: copy.start.safetyHeading })).toHaveLength(1);
  });
});
