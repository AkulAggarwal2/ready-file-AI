// What the court forms leave out, and what the Court forms step tells her about it. All data is fictional.
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { copy } from '../src/content';
import { begin, loadSample, renderApp, toQuestions, type User } from './helpers';

// Every required field counts as filled, so the "complete" message can show.
vi.mock('../src/forms/questionnaire', async (importActual) => ({
  ...(await importActual<typeof import('../src/forms/questionnaire')>()),
  missingRequired: () => [],
}));

async function toReview(user: User) {
  await begin(user, 'Stalking');
  await loadSample(user, 'one');
  await toQuestions(user);
  await user.click(screen.getByRole('button', { name: copy.check.toReview }));
}

describe('Parts of her story the court forms do not print', () => {
  it('says so on the Review screen and on the Court forms intro', async () => {
    const user = renderApp();
    await toReview(user);
    expect(screen.getByText(copy.review.notOnForm)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: copy.review.toForms }));
    expect(screen.getByText(copy.forms.notOnForm)).toBeInTheDocument();
  });

  it("says so in the child's words for a child's petition", async () => {
    const user = renderApp();
    for (const option of ['My child, or a child I am the guardian of', 'Ask for a new protection order', "I am the child's parent", "At or near the child's home"]) {
      await user.click(screen.getByRole('radio', { name: option }));
      await user.click(screen.getByRole('button', { name: copy.route.continue }));
    }
    await user.click(screen.getByRole('button', { name: copy.route.toPetition }));
    await user.click(screen.getByRole('button', { name: copy.start.begin }));
    await loadSample(user, 'one');
    await toQuestions(user);
    await user.click(screen.getByRole('button', { name: copy.check.toReview }));
    expect(screen.getByText(copy.child.review.notOnForm)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: copy.review.toForms }));
    expect(screen.getByText(copy.child.forms.notOnForm)).toBeInTheDocument();
  });
});

describe('When no order is chosen at question 9', () => {
  it('softens the complete message and notes that no order is asked for, until she chooses one', async () => {
    const user = renderApp();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: copy.review.toForms }));
    await user.click(screen.getByRole('button', { name: copy.forms.downloadHeading }));
    expect(screen.getByText(copy.forms.complete)).toBeInTheDocument();
    expect(screen.getByText(copy.forms.noOrders)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Orders the judge can make right away' }));
    await user.click(screen.getByRole('checkbox', { name: /not to harass, bother, call, contact/ }));
    await user.click(screen.getByRole('button', { name: copy.forms.downloadHeading }));
    expect(screen.getByText(copy.forms.complete)).toBeInTheDocument();
    expect(screen.queryByText(copy.forms.noOrders)).toBeNull();
  });
});
