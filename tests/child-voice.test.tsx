// A parent or next friend filing for a child sees the child's wording, not "you" and "me".
// All names are fictional.
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { copy, copyFor, questionText, safetyQuestions } from '../src/content';
import { createIncident } from '../src/organizer';
import { summarySections, summaryText } from '../src/review/summary';
import { begin, loadSample, renderApp, toQuestions, type User } from './helpers';

vi.mock('../src/safety/leaveSite', () => ({ leaveSite: vi.fn() }));

const summaryOf = () => document.querySelector('pre.summary')?.textContent ?? '';

async function toChildStart(user: User) {
  for (const option of ['My child, or a child I am the guardian of', 'Ask for a new protection order', "I am the child's parent", "At or near the child's home"]) {
    await user.click(screen.getByRole('radio', { name: option }));
    await user.click(screen.getByRole('button', { name: copy.route.continue }));
  }
  await user.click(screen.getByRole('button', { name: copy.route.toPetition }));
}

describe('petition for a child, in the child\'s voice', () => {
  it('asks each safety question about the child, and keeps the adult wording for adults', () => {
    for (const id of ['threat', 'choke', 'kids', 'release']) {
      const q = safetyQuestions.find((item) => item.id === id)!;
      expect(q.childQuestion, id).toBeTruthy();
      expect(questionText(q, 'child')).not.toMatch(/\byou\b|\byour\b/i);
      expect(questionText(q, 'adult')).toBe(q.question);
    }
    // These two do not name the person asking, so the adult wording is shared.
    expect(questionText(safetyQuestions.find((q) => q.id === 'weapon')!, 'child')).not.toMatch(/\byou\b/i);
    expect(questionText(safetyQuestions.find((q) => q.id === 'recent')!, 'child')).not.toMatch(/\byou\b/i);
  });

  it('shows the child wording on the Questions step and in the review summary', async () => {
    const user = renderApp();
    await toChildStart(user);
    await user.click(screen.getByRole('button', { name: copy.start.begin }));
    await loadSample(user, 'one');
    await toQuestions(user);

    expect(screen.queryByRole('group', { name: /kill you/ })).toBeNull();
    expect(screen.queryByRole('group', { name: /strangled you/ })).toBeNull();
    expect(screen.queryByRole('group', { name: /Are children at risk/ })).toBeNull();
    const choke = screen.getByRole('group', { name: /choked or strangled the child\?/ });
    await user.click(within(choke).getByRole('radio', { name: copy.safety.answers.yes }));
    expect(screen.getByRole('group', { name: /threatened to kill the child or someone close to the child\?/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.check.toReview }));
    expect(summaryOf()).toContain('Has the person ever choked or strangled the child? Yes');
    expect(summaryOf()).not.toContain('strangled you');
  });

  it('lists PO-0101 and PO-0103 on Review for a child, and PO-0100 and PO-0102 for an adult', async () => {
    const user = renderApp();
    await toChildStart(user);
    await user.click(screen.getByRole('button', { name: copy.start.begin }));
    await loadSample(user, 'one');
    await toQuestions(user);
    await user.click(screen.getByRole('button', { name: copy.check.toReview }));
    const checklist = document.querySelector('.form-checklist')?.textContent ?? '';
    expect(checklist).toContain('PO-0101');
    expect(checklist).not.toContain('PO-0100');
    expect(document.querySelector('.callout .hint')?.textContent).toContain('petition for a child (PO-0101), its instructions (PO-0103)');
    expect(document.body.textContent).not.toContain('PO-0102');
  });

  it('adult review still names PO-0100 and PO-0102', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await loadSample(user, 'one');
    await toQuestions(user);
    await user.click(screen.getByRole('button', { name: copy.check.toReview }));
    expect(document.querySelector('.form-checklist')?.textContent).toContain('PO-0100');
    expect(document.querySelector('.callout .hint')?.textContent).toContain('(PO-0100), its instructions (PO-0102)');
  });
});

describe('review summary wording', () => {
  const incident = createIncident({ description: 'Hit the child.', feeling: 'scared' });
  const person = { threat: 'He said he would come back.', askedToStop: 'yes' as const, askedToStopDetail: '', convicted: 'yes' as const };
  const text = (variant: 'adult' | 'child') =>
    summaryText(summarySections(['sex-offense'], [incident], '', null, person, { choke: 'yes' }, variant));

  it('speaks about the child for a child petition', () => {
    const t = text('child');
    expect(t).toContain('How it made the child feel: scared');
    expect(t).toContain('Why I think this person could hurt the child now:');
    expect(t).toContain('told this person to stop contacting the child: Yes');
    expect(t).toContain('convicted of a sex crime against the child');
    expect(t).not.toMatch(/made me feel|hurt me now|contacting me|against me/);
  });

  it('is unchanged for an adult petition', () => {
    const t = text('adult');
    expect(t).toContain('How it made me feel: scared');
    expect(t).toContain('Why I think this person could hurt me now:');
    expect(t).toContain('I told this person to stop contacting me: Yes');
    expect(t).toContain('Has the person ever choked or strangled you? Yes');
  });

  it('keeps the child override keys inside the adult summary keys', () => {
    for (const key of Object.keys(copy.child.summary)) expect(copy.summary, key).toHaveProperty(key);
    expect(copyFor('child').review.formItems.join(' ')).toContain('PO-0101');
  });
});
