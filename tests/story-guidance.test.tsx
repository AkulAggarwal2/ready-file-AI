import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { copy } from '../src/content';
import { addIncident, begin, goToStep, renderApp } from './helpers';

const STORY = 'He kept showing up at my work. It started in March and I was scared.';

function typeStory(text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: copy.story.label }), { target: { value: text } });
}

describe('Where "what happened" goes', () => {
  it('Incidents says what goes there, and Your story says it is for background', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    expect(screen.getByText(copy.organize.intro)).toBeInTheDocument();
    expect(copy.organize.intro).toMatch(/Put what happened here/);

    await goToStep(user, 'story');
    expect(screen.getByText(copy.story.intro)).toBeInTheDocument();
    expect(copy.story.intro).toMatch(/goes in your incidents/);
  });

  it('points a story with no incident descriptions back to Incidents, without changing anything', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await goToStep(user, 'story');
    expect(screen.queryByText(copy.story.noIncidentNote)).not.toBeInTheDocument();

    typeStory(STORY);
    expect(screen.getByText(copy.story.noIncidentNote)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.story.noIncidentButton }));
    expect(screen.getByRole('heading', { level: 1, name: copy.organize.heading })).toBeInTheDocument();
    // Nothing was split or invented: no incidents were made from the story.
    expect(screen.getByText(copy.organize.empty)).toBeInTheDocument();

    await goToStep(user, 'story');
    expect(screen.getByRole('textbox', { name: copy.story.label })).toHaveValue(STORY);
  });

  it('hides the note once an incident has a description', async () => {
    const user = renderApp();
    await begin(user, 'Stalking');
    await addIncident(user, 'He followed me to my car.');
    await goToStep(user, 'story');
    typeStory(STORY);
    expect(screen.queryByText(copy.story.noIncidentNote)).not.toBeInTheDocument();
  });
});
