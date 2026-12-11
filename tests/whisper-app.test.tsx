// Voice typing in a browser without on-device speech recognition (like Firefox
// or Safari): the app picks Whisper, downloads it on first use, and every
// microphone works as in Chrome. A stand-in for Whisper is used here; the
// real model is measured in the voice lab and checked in each browser.
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copy, fill } from '../src/content';
import { checkOnDeviceSpeech, createOnDeviceRecognition, installOnDeviceSpeech } from '../src/voice/speechRecognition';
import { begin, renderApp, type User } from './helpers';
import { FakeRecognition, installSpeech, latestRecognition, uninstallVoice } from './fakeVoice';

const whisper = vi.hoisted(() => ({
  can: true,
  status: 'downloadable' as 'available' | 'downloadable' | 'unavailable',
  problem: null as 'slow' | 'failed' | null,
  // Resolves the download, when a test wants to hold it.
  finishInstall: null as ((ok: boolean) => void) | null,
  holdInstall: false,
}));

vi.mock('../src/voice/whisper/engine', async () => {
  const { FakeRecognition: Fake } = await import('./fakeVoice');
  return {
    canUseWhisper: () => whisper.can,
    whisperStatus: () => (whisper.can ? whisper.status : 'unavailable'),
    whisperProblem: () => whisper.problem,
    watchWhisper: () => () => {},
    installWhisper: vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          const finish = (ok: boolean) => {
            if (ok) whisper.status = 'available';
            resolve(ok);
          };
          if (whisper.holdInstall) whisper.finishInstall = finish;
          else finish(whisper.problem === null);
        }),
    ),
    createWhisperRecognition: vi.fn(() => {
      const recognition = new Fake();
      recognition.processLocally = true;
      return recognition;
    }),
  };
});
vi.mock('../src/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/config')>()),
  VOICE_PAUSE_MS: 20,
  TIDY_TIMEOUT_MS: 300,
}));
vi.mock('../src/safety/leaveSite', () => ({ leaveSite: vi.fn() }));

const f = copy.voice.field;
const speakName = (label: string) => fill(f.speak, { field: label });

async function toStory(user: User) {
  await begin(user, 'Stalking');
  await user.click(screen.getByRole('button', { name: copy.organize.confirm }));
}

beforeEach(() => {
  whisper.can = true;
  whisper.status = 'downloadable';
  whisper.problem = null;
  whisper.holdInstall = false;
  whisper.finishInstall = null;
  // A browser like Firefox: no speech recognition of its own.
  uninstallVoice();
});

afterEach(() => {
  uninstallVoice();
});

describe('choosing the speech engine', () => {
  it("uses the browser's own on-device recognition when it has it", async () => {
    installSpeech();
    expect(await checkOnDeviceSpeech('en-US')).toEqual({ status: 'available', detail: 'available', engine: 'browser' });
  });

  it('uses Whisper when the browser has none, to download on first use', async () => {
    expect(await checkOnDeviceSpeech('en-US')).toEqual({
      status: 'downloadable',
      detail: 'whisper downloadable',
      engine: 'whisper',
    });
  });

  it("uses Whisper when the browser can't do this language on the device", async () => {
    installSpeech();
    FakeRecognition.availability = 'unavailable';
    expect((await checkOnDeviceSpeech('en-US')).engine).toBe('whisper');
  });

  it('offers nothing when neither works, like on a phone', async () => {
    whisper.can = false;
    expect(await checkOnDeviceSpeech('en-US')).toEqual({ status: 'unavailable', detail: 'no-speech-api' });
  });

  it('downloads and listens with the engine it chose', async () => {
    const engine = await import('../src/voice/whisper/engine');
    expect(await installOnDeviceSpeech('en-US', 'whisper')).toBe(true);
    expect(engine.installWhisper).toHaveBeenCalled();
    expect(createOnDeviceRecognition('en-US', 'whisper')).toBeInstanceOf(FakeRecognition);
    expect(engine.createWhisperRecognition).toHaveBeenCalledWith('en-US');
  });
});

describe('voice typing in a browser like Firefox or Safari', () => {
  it('puts a microphone in every text box', async () => {
    const user = renderApp();
    await toStory(user);
    expect(await screen.findByRole('button', { name: speakName(copy.story.label) })).toBeInTheDocument();
    expect(screen.getByText(f.note)).toBeInTheDocument();
  });

  it('downloads Whisper on the first press, saying so, then listens', async () => {
    whisper.holdInstall = true;
    const user = renderApp();
    await toStory(user);
    await user.click(await screen.findByRole('button', { name: speakName(copy.story.label) }));
    expect(await screen.findByText(copy.voice.preparingWhisper)).toBeInTheDocument();

    act(() => whisper.finishInstall!(true));
    await waitFor(() => expect(latestRecognition().started).toBe(true));
    act(() => latestRecognition().say('he followed me home'));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: copy.story.label })).toHaveValue('he followed me home.'),
    );
  });

  it('says so, and offers typing, when this computer is too slow', async () => {
    whisper.problem = 'slow';
    const user = renderApp();
    await toStory(user);
    await user.click(await screen.findByRole('button', { name: speakName(copy.story.label) }));
    expect(await screen.findByText(copy.voice.errors.slow)).toBeInTheDocument();
  });

  it('offers the whole form by voice on the first screen', async () => {
    renderApp();
    expect(await screen.findByRole('button', { name: copy.voice.handsFree.turnOn })).toBeInTheDocument();
  });

  it('names every browser voice works in, where it does not work', async () => {
    whisper.can = false;
    renderApp();
    expect(await screen.findByText(copy.voice.handsFree.offerUnavailableAnyBrowser)).toBeInTheDocument();
  });
});

describe('from persona testing: Safari and Firefox', () => {
  it('after a failed download, says to check the connection, and tries again on the next press', async () => {
    whisper.problem = 'failed';
    const engine = await import('../src/voice/whisper/engine');
    const user = renderApp();
    await toStory(user);
    const microphone = await screen.findByRole('button', { name: speakName(copy.story.label) });
    await user.click(microphone);
    expect(await screen.findByText(copy.voice.errors.download)).toBeInTheDocument();

    // The connection is back.
    whisper.problem = null;
    await user.click(microphone);
    await waitFor(() => expect(latestRecognition().started).toBe(true));
    expect(vi.mocked(engine.installWhisper).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('turns voice control off, and says why, when this computer is too slow', async () => {
    whisper.problem = 'slow';
    const user = renderApp();
    await user.click(await screen.findByRole('button', { name: copy.voice.handsFree.turnOn }));
    // In the bar, and announced to screen readers.
    const bar = await screen.findByRole('region', { name: copy.voice.handsFree.barLabel });
    await waitFor(() => expect(within(bar).getByRole('status')).toHaveTextContent(copy.voice.errors.slow));
    expect(screen.getByRole('switch', { name: copy.voice.handsFree.switchLabel })).toHaveAttribute('aria-checked', 'false');
  });

  it('says "hearing you" while Whisper waits for her to pause, not a bare "…"', async () => {
    const user = renderApp();
    await toStory(user);
    await user.click(await screen.findByRole('button', { name: speakName(copy.story.label) }));
    await waitFor(() => expect(latestRecognition().started).toBe(true));
    act(() => latestRecognition().hear('…'));
    expect(screen.getByText(copy.voice.hearingWhisper)).toBeInTheDocument();
  });
});
