import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { copy } from '../src/content';
import { renderApp, toStart } from './helpers';

describe('The Start screen', () => {
  it('keeps what she checked when she jumps to another step without pressing Start', async () => {
    const user = renderApp();
    await toStart(user);
    await user.click(screen.getByRole('checkbox', { name: copy.start.grounds.stalking }));

    await user.click(screen.getByRole('button', { name: /^Step 3: / }));
    await user.click(screen.getByRole('button', { name: /^Step 2: / }));

    expect(screen.getByRole('checkbox', { name: copy.start.grounds.stalking })).toBeChecked();
  });
});
