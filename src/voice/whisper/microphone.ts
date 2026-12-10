// The microphone, as 16 kHz sound for Whisper. The sound stays in memory on
// this device: it is never recorded to a file or sent anywhere.
import { downsample } from './phrases';
// Copied into the build as its own file: audio worklets load by address.
import captureWorkletUrl from './capture-worklet.js?worker&url';

export interface Microphone {
  stop(): void;
}

/** Why the microphone couldn't be opened, named like the browser's speech recognition errors. */
export type MicrophoneProblem = 'not-allowed' | 'audio-capture';

export class MicrophoneError extends Error {
  constructor(readonly problem: MicrophoneProblem) {
    super(problem);
  }
}

/** Opens the microphone and calls onSound with 16 kHz chunks until stopped. */
export async function openMicrophone(onSound: (chunk: Float32Array) => void): Promise<Microphone> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    throw new MicrophoneError(name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
  }

  // The device's own rate: Firefox can't mix a microphone into a context at another rate.
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  // Silent output keeps the capture node running in every browser.
  const silent = context.createGain();
  silent.gain.value = 0;
  silent.connect(context.destination);
  const send = (chunk: Float32Array) => onSound(downsample(chunk, context.sampleRate));

  let node: AudioNode;
  if (context.audioWorklet) {
    await context.audioWorklet.addModule(captureWorkletUrl);
    const worklet = new AudioWorkletNode(context, 'readyfile-capture');
    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => send(event.data);
    node = worklet;
  } else {
    // Older browsers without audio worklets.
    const processor = context.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = (event) => send(event.inputBuffer.getChannelData(0).slice());
    node = processor;
  }
  source.connect(node);
  node.connect(silent);
  if (context.state === 'suspended') await context.resume();

  return {
    stop() {
      source.disconnect();
      node.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}
