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

function getRuntime(id: string): MediaRuntime {
  let runtime = runtimes.get(id);
  if (!runtime) {
    runtime = {};
    runtimes.set(id, runtime);
  }
  return runtime;
}

function stopTracks(stream?: MediaStream): void {
  stream?.getTracks().forEach((track) => {
    try { track.stop(); } catch { /* already stopped */ }
  });
}

function revokeRuntimeUrl(runtime: MediaRuntime): void {
  if (runtime.objectUrl) URL.revokeObjectURL(runtime.objectUrl);
  runtime.objectUrl = undefined;
}

export function attachMedia(input: InputDef, blob: Blob): void {
  const runtime = getRuntime(input.id);
  revokeRuntimeUrl(runtime);
  const url = URL.createObjectURL(blob);
  runtime.objectUrl = url;
  if (input.type === 'video' || input.type === 'replay') {
    const video = runtime.video ?? document.createElement('video');
    video.autoplay = true;
    video.muted = false;
    video.volume = 1;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.loop = input.loop ?? true;
    video.preload = 'auto';
    video.playbackRate = input.playbackRate ?? 1;
    video.src = url;
    runtime.video = video;
    if (input.hasAudio) audioEngine.attachElement(input.id, video);
    video.play().catch(() => {
      // The first frame still renders; playback resumes on the next gesture.
    });
  } else if (input.type === 'audio') {
    const audio = runtime.audio ?? document.createElement('audio');
    audio.loop = input.loop ?? true;
    audio.preload = 'auto';
    audio.src = url;
    runtime.audio = audio;
    audioEngine.attachElement(input.id, audio);
    audio.play().catch(() => undefined);
  } else if (input.type === 'image') {
    const image = runtime.image ?? new Image();
    image.decoding = 'async';
    image.onload = () => undefined;
    image.src = url;
    runtime.image = image;
  }
}

export async function attachMediaById(input: InputDef): Promise<boolean> {
  if (!input.assetId) return false;
  const { getAsset } = await import('./idb');
  const blob = await getAsset(input.assetId);
  if (!blob) return false;
  attachMedia(input, blob);
  return true;
}

export function attachStream(input: InputDef, stream: MediaStream): void {
  const runtime = getRuntime(input.id);
  stopTracks(runtime.stream);
  revokeRuntimeUrl(runtime);
  runtime.stream = stream;
  const video = runtime.video ?? document.createElement('video');
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  runtime.video = video;
  video.play().catch(() => undefined);
  if (stream.getAudioTracks().length > 0) {
    audioEngine.attachStream(input.id, stream);
  }
}

export async function requestCamera(input: InputDef, audio: boolean): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio });
  attachStream(input, stream);
  return stream;
}

export async function requestScreen(input: InputDef, audio: boolean): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio,
  } as DisplayMediaStreamOptions);
  attachStream(input, stream);
  return stream;
}

export function getMedia(id: string): MediaRuntime | undefined {
  return runtimes.get(id);
}

export function clearMedia(id: string): void {
  const runtime = runtimes.get(id);
  if (!runtime) return;
  audioEngine.detach(id);
  stopTracks(runtime.stream);
  revokeRuntimeUrl(runtime);
  if (runtime.video) {
    runtime.video.pause();
    runtime.video.srcObject = null;
    runtime.video.removeAttribute('src');
    runtime.video.load();
  }
  if (runtime.audio) {
    runtime.audio.pause();
    runtime.audio.removeAttribute('src');
    runtime.audio.load();
  }
  if (runtime.image) runtime.image.src = '';
  runtimes.delete(id);
}

export function clearAllMedia(): void {
  for (const id of [...runtimes.keys()]) clearMedia(id);
}