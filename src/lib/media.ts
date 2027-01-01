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

/** Every live track of the attached camera, screen or microphone streams. */
export function getLiveSourceTracks(): MediaStreamTrack[] {
  const tracks: MediaStreamTrack[] = [];
  for (const runtime of runtimes.values()) {
    if (!runtime.stream) continue;
    for (const track of runtime.stream.getTracks()) {
      if (track.readyState === 'live') tracks.push(track);
    }
  }
  return tracks;
}

export interface ClipPlayback {
  paused: boolean;
  ended: boolean;
  currentTime: number;
  duration: number;
}

function getClipElement(id: string): HTMLVideoElement | HTMLAudioElement | undefined {
  const runtime = runtimes.get(id);
  return runtime?.video ?? runtime?.audio;
}

/** Reads the live play position of a video or audio file input. */
export function getClipPlayback(id: string): ClipPlayback | null {
  const el = getClipElement(id);
  if (!el) return null;
  const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
  return {
    paused: el.paused,
    ended: el.ended,
    currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
    duration,
  };
}

/** Plays or pauses a video or audio file input. */
export function toggleClipPlayback(id: string): void {
  const el = getClipElement(id);
  if (!el) return;
  if (el.paused) {
    if (el.ended) {
      try {
        el.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata is ready.
      }
    }
    void el.play().catch(() => undefined);
  } else {
    el.pause();
  }
}

/** Restarts a video or audio file input from the beginning and plays it. */
export function restartClipPlayback(id: string): boolean {
  const el = getClipElement(id);
  if (!el) return false;
  try {
    el.currentTime = 0;
  } catch {
    // Ignore seek errors before metadata is ready.
  }
  void el.play().catch(() => undefined);
  return true;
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
