import { audioEngine } from '../audio/AudioEngine';
import type { InputDef } from '../types';

export interface MediaRuntime {
  video?: HTMLVideoElement;
  audio?: HTMLAudioElement;
  image?: HTMLImageElement;
  stream?: MediaStream;
  objectUrl?: string;
}

const runtimes = new Map<string, MediaRuntime>();

export function getMediaRuntime(id: string): MediaRuntime | undefined {
  return runtimes.get(id);
}

export function attachStreamInput(input: InputDef, stream: MediaStream): void {
  detachMedia(input.id);
  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  const runtime: MediaRuntime = { video, stream };
  runtimes.set(input.id, runtime);
  void video.play().catch(() => {
    // The stream still renders its first frame; playback resumes on the next gesture.
  });
  audioEngine.attachStream(input, stream);
}

export async function attachBlobInput(input: InputDef, blob: Blob): Promise<void> {
  detachMedia(input.id);
  const url = URL.createObjectURL(blob);
  if (input.type === 'image') {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    runtimes.set(input.id, { image, objectUrl: url });
    audioEngine.attachEmpty(input);
    return;
  }

  if (input.type === 'audio') {
    if (input.demoKind === 'pad') {
      URL.revokeObjectURL(url);
      runtimes.set(input.id, {});
      audioEngine.attachPad(input);
      return;
    }
    const audio = document.createElement('audio');
    audio.src = url;
    audio.loop = true;
    audio.autoplay = true;
    audio.preload = 'auto';
    runtimes.set(input.id, { audio, objectUrl: url });
    void audio.play().catch(() => undefined);
    audioEngine.attachElement(input, audio);
    return;
  }

  // Video files (camera-style inputs are handled by attachStreamInput).
  const video = document.createElement('video');
  video.src = url;
  video.loop = input.loop !== false;
  video.playbackRate = Math.min(2, Math.max(0.25, input.playbackRate ?? 1));
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.preload = 'auto';
  runtimes.set(input.id, { video, objectUrl: url });
  void video.play().catch(() => undefined);
  audioEngine.attachElement(input, video);
}

export function attachSynthPad(input: InputDef): void {
  detachMedia(input.id);
  runtimes.set(input.id, {});
  audioEngine.attachPad(input);
}

export function detachMedia(id: string, keepAudioPending = false): void {
  const runtime = runtimes.get(id);
  if (runtime) {
    runtime.stream?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // track already stopped
      }
    });
    if (runtime.video) {
      runtime.video.pause();
      runtime.video.srcObject = null;
      runtime.video.removeAttribute('src');
    }
    if (runtime.audio) {
      runtime.audio.pause();
      runtime.audio.removeAttribute('src');
    }
    if (runtime.image) {
      runtime.image.onload = null;
      runtime.image.src = '';
    }
    if (runtime.objectUrl) URL.revokeObjectURL(runtime.objectUrl);
    runtimes.delete(id);
  }
  if (!keepAudioPending) audioEngine.detachInput(id);
}

export function detachAllMedia(): void {
  for (const id of [...runtimes.keys()]) detachMedia(id, true);
  audioEngine.clearInputs();
}
