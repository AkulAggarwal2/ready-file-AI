import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { copy, fill } from '../src/content';
import { addIncident, begin, renderApp } from './helpers';

const LOG = 'March 3: He came to my door.\nMarch 9: He called me all night.\nMarch 15: He waited at my work.';
const NOTE = fill(copy.incident.logSplit.note, { n: 3 });

describe('A pasted log of several times', () => {
  it('offers to split, and only splits when she chooses to', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await addIncident(user, LOG);

    expect(screen.getByText(NOTE)).toBeInTheDocument();
    // The offer changes nothing by itself.
    expect(screen.getAllByRole('textbox', { name: copy.incident.descriptionLabel })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: fill(copy.incident.logSplit.split, { n: 3 }) }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    // Each dated line is its own incident, with its words kept.
    expect(screen.getAllByText('March 9: He called me all night.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('March 15: He waited at my work.').length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: copy.incident.descriptionLabel })).toHaveValue('March 3: He came to my door.');
    expect(screen.getAllByRole('button', { name: copy.incident.edit })).toHaveLength(2);
  });

  it('keeps one incident when she picks "Keep as one"', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await addIncident(user, LOG);
    await user.click(screen.getByRole('button', { name: copy.incident.logSplit.keep }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: copy.incident.descriptionLabel })).toHaveValue(LOG);
  });

  it('shows nothing for one dated line, and appears once there are two', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await addIncident(user, 'March 3: He came to my door.');
    expect(screen.queryByRole('button', { name: copy.incident.logSplit.keep })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: copy.incident.descriptionLabel }), { target: { value: LOG } });
    expect(screen.getByRole('button', { name: copy.incident.logSplit.keep })).toBeInTheDocument();
  });
});
