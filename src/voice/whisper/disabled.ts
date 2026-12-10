// Used in place of engine.ts in a production build made without
// VITE_ENABLE_WHISPER=true (see vite.config.ts), so that build has no Whisper
// code, model, or runtime at all. Voice typing then needs the browser's own
// on-device speech recognition, as before.
import type { Recognition } from '../speechRecognition';

export type WhisperStatus = 'available' | 'downloadable' | 'unavailable';
export type WhisperProblem = 'slow' | 'failed';

export const canUseWhisper = (): boolean => false;
export const whisperStatus = (): WhisperStatus => 'unavailable';
export const whisperProblem = (): WhisperProblem | null => null;
export const installWhisper = async (): Promise<boolean> => false;
export const watchWhisper = (_onChange: () => void): (() => void) => () => {};
export function createWhisperRecognition(_lang: string): Recognition {
  throw new Error('Whisper is not in this build');
}
