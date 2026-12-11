import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { copy } from '../src/content';
import { addIncident, begin, renderApp } from './helpers';

describe('"Who was there?" hint', () => {
  it('fits online and phone incidents, and says it can be left blank', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await addIncident(user, 'He sent messages all night.');
    expect(screen.getByText(copy.incident.presentHint)).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: copy.incident.howLabel }), copy.incident.how.online);
    expect(screen.getByText(copy.incident.presentHintRemote)).toBeInTheDocument();
    expect(screen.queryByText(copy.incident.presentHint)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: copy.incident.howLabel }), copy.incident.how['in-person']);
    expect(screen.getByText(copy.incident.presentHint)).toBeInTheDocument();
  });
});
