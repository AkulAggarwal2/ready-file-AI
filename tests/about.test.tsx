// The About page (about.html). All data is fictional.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import aboutCopy from '../content/about-copy.json';
import { AboutPage } from '../src/about/AboutPage';
import { copy } from '../src/content';
import { leaveSite } from '../src/safety/leaveSite';

vi.mock('../src/safety/leaveSite', () => ({ leaveSite: vi.fn() }));

describe('About page', () => {
  it('says what ReadyFile is, why it matters, and what it does not do', () => {
    render(<AboutPage />);
    expect(screen.getByRole('heading', { level: 1, name: aboutCopy.heading })).toBeInTheDocument();
    for (const s of Object.values(aboutCopy.sections)) {
      expect(screen.getByRole('heading', { level: 2, name: s.heading })).toBeInTheDocument();
    }
    expect(screen.getByText(/Lena is a made-up person/)).toBeInTheDocument();
    expect(screen.getByText('File anything with a court.')).toBeInTheDocument();
    expect(screen.getByText(/92 counties/)).toBeInTheDocument();
  });

  it('starts the app with a plain link, and lists the advocate contacts', () => {
    render(<AboutPage />);
    for (const link of screen.getAllByRole('link', { name: aboutCopy.start })) {
      expect(link).toHaveAttribute('href', 'index.html');
    }
    expect(screen.getAllByRole('link', { name: '1-800-332-7385' })[0]).toHaveAttribute('href', 'tel:18003327385');
  });

  it('keeps Talk to an advocate in the header', () => {
    render(<AboutPage />);
    expect(screen.getByRole('button', { name: copy.resources.show })).toBeInTheDocument();
  });

  it('keeps Quick exit, which leaves the site', async () => {
    const user = userEvent.setup();
    render(<AboutPage />);
    await user.click(screen.getByRole('button', { name: copy.quickExit.label }));
    expect(leaveSite).toHaveBeenCalledWith(copy.quickExit.url);
  });

  it('has no axe violations', async () => {
    render(<AboutPage />);
    const results = await axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it('uses the same neutral tab title as the app', () => {
    const html = readFileSync('about.html', 'utf8');
    expect(html).toMatch(/<title>Notes<\/title>/);
  });
});
