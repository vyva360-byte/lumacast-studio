import { audioEngine } from '../audio/AudioEngine';
import { engine } from '../engine/StudioEngine';
import { preloadDemoAssets } from '../lib/demoAssets';
import { resolveEncoding } from '../lib/encoding';
import { wireWindowFullscreenButton } from '../lib/fullscreen';
import { deleteAsset, getAsset, putAsset } from '../lib/idb';
import {
  attachBlobInput,
  attachStreamInput,
  attachSynthPad,
  detachAllMedia,
  detachMedia,
  getLiveSourceTracks,
  getMediaRuntime,
  restartClipPlayback,
} from '../lib/media';
import { cleanProjectReferences, parseProjectFile, serializeProject } from '../lib/project';
import {
  addRecordingChunk,
  bindTrackEnded,
  createRecordingGuard,
  finalizeRecordingGuard,
  flushRecorder,
  interruptedFileName,
  pauseRecordingGuard,
  recordingFileName,
  resumeRecordingGuard,
  type RecordingEndReason,
  type RecordingGuardState,
  type TrackEndedBinding,
} from '../lib/recordingRecovery';
import {
  appendStoredChunk,
  createStoredSession,
  discardStoredSession,
  listRecoverableStoredSessions,
  markStoredSession,
  readStoredRecordingBlob,
  recordingStorageAvailable,
} from '../lib/recordingStore';
import { downloadBlob, safeFileName, uid } from '../lib/utils';
import { makeDemoInput, makeTitleInput } from './seed';
import { useStudio } from './store';
import type { DemoKind, InputDef, RecordingClip, TitleKind } from '../types';

// ------------------------------------------------------------------ bootstrap

let bootstrapped = false;

export function bootstrapStudio(): void {
  if (bootstrapped) return;
  bootstrapped = true;
  preloadDemoAssets();
  audioEngine.bindGlobalUnlock();
  engine.init();

  useStudio.subscribe((state) => {
    audioEngine.updateMix(state);
  });

  // Attach the seeded demo pad so the mixer and audio meters come alive once audio unlocks.
  const pad = useStudio.getState().project.inputs.find((i) => i.type === 'audio' && i.demoKind === 'pad');
  if (pad) attachSynthPad(pad);
  audioEngine.updateMix(useStudio.getState());

  window.addEventListener('beforeunload', (event) => {
    const s = useStudio.getState();
    if (s.record.status === 'recording' || s.stream.status === 'live' || s.stream.status === 'connecting') {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // Recover any recording that a reload or crash left unfinished in browser storage.
  void recoverStoredRecordings();
}

// -------------------------------------------------------------------- helpers

function toast(message: string, tone: 'info' | 'success' | 'error' | 'warn' = 'info'): void {
  useStudio.getState().pushToast(message, tone);
}

function humanError(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return fallback;
}

function mediaError(err: unknown, source: 'camera' | 'screen' | 'microphone'): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (source === 'camera') return 'Camera access was denied. Allow camera and microphone access in the browser, then try again.';
    if (source === 'microphone') return 'Microphone access was denied. Allow microphone access in the browser, then try again.';
    return 'Screen sharing was cancelled or blocked by the browser.';
  }
  if (name === 'NotFoundError') {
    if (source === 'camera') return 'No camera was found on this device.';
    if (source === 'microphone') return 'No microphone was found on this device.';
    return 'No screen was found to share.';
  }
  if (name === 'NotReadableError') return 'The device is busy in another application.';
  if (name === 'OverconstrainedError') return 'The requested media settings are not supported by this device.';
  return humanError(err, `Could not start the ${source}.`);
}

function nextInputName(prefix: string, projectInputs: InputDef[]): string {
  let n = 1;
  const names = new Set(projectInputs.map((i) => i.name));
  while (names.has(`${prefix} ${n}`)) n += 1;
  return `${prefix} ${n}`;
}

function addAndQueue(input: InputDef, message: string, openControl = false): void {
  void audioEngine.resume();
  const store = useStudio.getState();
  store.addInput(input, true);
  store.setPreview(input.id);
  if (openControl) store.setRightTab('control');
  store.closeModal();
  toast(message, 'success');
}

// ----------------------------------------------------------------- switching

function bumpReplayIfNeeded(inputId: string | null): void {
  if (!inputId) return;
  const input = useStudio.getState().project.inputs.find((i) => i.id === inputId);
  if (input?.type === 'replay') {
    useStudio.getState().updateInput(inputId, (i) => ({ ...i, replayNonce: (i.replayNonce ?? 0) + 1 }), false);
  }
}

/** Restarts a video clip marked Restart on take when it moves to Program. */
function restartOnTakeIfNeeded(inputId: string | null): void {
  if (!inputId) return;
  const input = useStudio.getState().project.inputs.find((i) => i.id === inputId);
  if (!input || input.type !== 'video' || !input.restartOnTake) return;
  restartClipPlayback(inputId);
}

/** Restarts the incoming clip after a manual T-bar take commits to Program. */
export function restartOnProgramTake(): void {
  if (!engine.isManualTransition()) return;
  restartOnTakeIfNeeded(useStudio.getState().project.programId);
}

export function queuePreview(id: string): void {
  const store = useStudio.getState();
  store.setPreview(id);
  store.setSelectedId(id);
}

export function takeToProgram(): void {
  const store = useStudio.getState();
  const { previewId, programId, transitionType, settings } = store.project;
  if (!previewId) {
    toast('Queue a source in Preview first.', 'warn');
    return;
  }
  if (previewId === programId) {
    toast('That source is already on Program.', 'info');
    return;
  }
  engine.completeTransitionNow();
  bumpReplayIfNeeded(previewId);
  const swapped = useStudio.getState().swapBuses();
  if (!swapped) return;
  restartOnTakeIfNeeded(swapped.to);
  if (transitionType === 'cut' || settings.transitionDurationMs < 60) return;
  engine.startTransition(swapped.from, swapped.to, transitionType, settings.transitionDurationMs);
}

export function cutToProgram(): void {
  const store = useStudio.getState();
  const { previewId, programId } = store.project;
  if (!previewId) {
    toast('Queue a source in Preview first.', 'warn');
    return;
  }
  if (previewId === programId) {
    toast('That source is already on Program.', 'info');
    return;
  }
  engine.completeTransitionNow();
  bumpReplayIfNeeded(previewId);
  useStudio.getState().swapBuses();
  restartOnTakeIfNeeded(previewId);
}

export function takeInputLive(id: string): void {
  queuePreview(id);
  cutToProgram();
}

export function beginTBar(): boolean {
  if (engine.isManualTransition()) return true;
  engine.completeTransitionNow();
  const store = useStudio.getState();
  const { previewId, programId, transitionType } = store.project;
  if (!previewId || previewId === programId) return false;
  bumpReplayIfNeeded(previewId);
  const swapped = useStudio.getState().swapBuses();
  if (!swapped) return false;
  engine.beginManual(swapped.from, swapped.to, transitionType === 'cut' ? 'fade' : transitionType);
  return true;
}

export function toggleFtb(): void {
  const store = useStudio.getState();
  const next = !store.ftb;
  store.toggleFtb();
  toast(next ? 'Fade to black engaged.' : 'Fade to black released.', 'info');
}

export function popOutOutput(): void {
  const state = useStudio.getState();
  let win: Window | null = null;
  try {
    win = window.open('', 'lumacast-output', 'popup=yes,width=960,height=540');
  } catch {
    win = null;
  }
  if (!win) {
    toast('The browser blocked the output window. Allow pop-ups for this site, then try again.', 'warn');
    return;
  }
  const stream = engine.captureProgramStream(state.project.settings.fps);
  win.document.open();
  win.document.write(
    '<!doctype html><html><head><meta charset="utf-8"><title>LumaCast Output</title><style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:contain;display:block}.fs{position:fixed;top:10px;right:10px;height:30px;padding:0 11px;border:1px solid rgba(255,255,255,.2);border-radius:7px;background:rgba(8,13,19,.72);color:#eef2f4;font:600 11.5px system-ui,sans-serif;cursor:pointer;opacity:.55;transition:opacity .15s ease}.fs:hover,.fs:focus-visible{opacity:1}</style></head><body><video id="lumacast-out" autoplay muted playsinline></video><button id="lumacast-out-fs" class="fs" type="button">Fullscreen</button></body></html>',
  );
  win.document.close();
  const video = win.document.getElementById('lumacast-out') as HTMLVideoElement | null;
  if (video) {
    video.srcObject = stream;
    void video.play().catch(() => undefined);
  }
  wireWindowFullscreenButton(win, win.document.getElementById('lumacast-out-fs'), () =>
    toast('Fullscreen was blocked by the browser.', 'warn'),
  );
  win.addEventListener('beforeunload', () => {
    stream.getTracks().forEach((track) => track.stop());
  });
  win.focus();
  toast('Output window opened (visual only, muted to avoid echo).', 'success');
}

// -------------------------------------------------------------------- inputs

export function addTitleInput(kind: TitleKind): void {
  const input = makeTitleInput(kind);
  input.overlayPreset = 'full';
  addAndQueue(input, `${input.name} added. Edit it in Control or assign it to an overlay.`, true);
}

export function addColorInput(color?: string): void {
  const palette = ['#14405c', '#3c2a6b', '#123f33', '#5b2434', '#3d3a22', '#1d2836'];
  const input: InputDef = {
    id: uid('color'),
    type: 'color',
    name: nextInputName('Colour', useStudio.getState().project.inputs),
    color: color ?? palette[useStudio.getState().project.inputs.filter((i) => i.type === 'color').length % palette.length],
    hasAudio: false,
    volume: 1,
    muted: false,
  };
  addAndQueue(input, 'Colour source added.', true);
}

export function addDemoInput(kind?: DemoKind): void {
  const existing = useStudio.getState().project.inputs.filter((i) => i.type === 'demo');
  const kinds: DemoKind[] = ['wide', 'skyline', 'guest', 'bars', 'countdown'];
  const nextKind = kind ?? kinds[existing.length % kinds.length];
  const sameKind = useStudio.getState().project.inputs.filter((i) => i.demoKind === nextKind && i.type === 'demo').length + 1;
  const input = makeDemoInput(nextKind, sameKind);
  addAndQueue(input, `${input.name} added as a built-in feed.`);
}

export async function addCameraInput(): Promise<void> {
  void audioEngine.resume();
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Camera capture is not available here. Use a browser on HTTPS or localhost.', 'error');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      audio: true,
    });
    const name = nextInputName('Camera', useStudio.getState().project.inputs);
    const input: InputDef = {
      id: uid('cam'),
      type: 'camera',
      name,
      hasAudio: stream.getAudioTracks().length > 0,
      volume: 0.85,
      muted: false,
    };
    addAndQueue(input, `${name} connected. Click Take to send it to Program.`);
    attachStreamInput(input, stream);
    useStudio.getState().setRightTab('control');
    stream.getVideoTracks()[0]?.addEventListener('ended', () => toast(`${name} capture ended.`, 'warn'));
  } catch (err) {
    toast(mediaError(err, 'camera'), 'error');
  }
}

export async function addScreenInput(): Promise<void> {
  void audioEngine.resume();
  if (!navigator.mediaDevices?.getDisplayMedia) {
    toast('Screen capture is not available in this browser.', 'error');
    return;
  }
  try {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch (err) {
      if (err instanceof TypeError || (err instanceof DOMException && err.name === 'NotSupportedError')) {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      } else {
        throw err;
      }
    }
    const name = nextInputName('Screen', useStudio.getState().project.inputs);
    const input: InputDef = {
      id: uid('screen'),
      type: 'screen',
      name,
      hasAudio: stream.getAudioTracks().length > 0,
      volume: 0.85,
      muted: false,
    };
    addAndQueue(input, `${name} is capturing.`);
    attachStreamInput(input, stream);
    useStudio.getState().setRightTab('control');
    stream.getVideoTracks()[0]?.addEventListener('ended', () => toast(`${name} screen share ended.`, 'warn'));
  } catch (err) {
    toast(mediaError(err, 'screen'), 'error');
  }
}

export async function addMicrophoneInput(): Promise<void> {
  void audioEngine.resume();
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Microphone capture is not available here. Use a browser on HTTPS or localhost.', 'error');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      toast('No microphone audio track was found on this device.', 'error');
      return;
    }
    const name = nextInputName('Microphone', useStudio.getState().project.inputs);
    const input: InputDef = {
      id: uid('mic'),
      type: 'mic',
      name,
      hasAudio: true,
      volume: 0.85,
      muted: false,
    };
    addAndQueue(input, `${name} connected. It is live in the Mixer now.`, true);
    attachStreamInput(input, stream);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => toast(`${name} capture ended.`, 'warn'));
  } catch (err) {
    toast(mediaError(err, 'microphone'), 'error');
  }
}

export type FileKind = 'video' | 'image' | 'audio';

export function pickFiles(kind: FileKind): void {
  useStudio.getState().closeModal();
  const accept = kind === 'video' ? 'video/*' : kind === 'image' ? 'image/*' : 'audio/*';
  const chooser = document.createElement('input');
  chooser.type = 'file';
  chooser.accept = accept;
  chooser.multiple = true;
  chooser.style.display = 'none';
  document.body.appendChild(chooser);
  const cleanup = () => chooser.remove();
  chooser.addEventListener(
    'change',
    () => {
      const files = Array.from(chooser.files ?? []);
      cleanup();
      if (files.length) void handleFiles(kind, files);
    },
    { once: true },
  );
  chooser.addEventListener('cancel', cleanup, { once: true });
  chooser.click();
}

interface MediaEntry {
  kind: FileKind;
  file: File;
}

async function addMediaEntries(entries: MediaEntry[]): Promise<void> {
  void audioEngine.resume();
  let added = 0;
  let storageWarned = false;
  const addedIds: string[] = [];
  for (const { kind, file } of entries) {
    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || (kind === 'video' ? 'Video' : kind === 'image' ? 'Image' : 'Audio');
    const input: InputDef = {
      id: uid(kind),
      type: kind,
      name: baseName.slice(0, 60),
      fileName: file.name,
      assetId: uid('asset'),
      hasAudio: kind === 'video' || kind === 'audio',
      volume: kind === 'video' || kind === 'audio' ? 0.85 : 1,
      muted: false,
      ...(kind === 'image' ? { kenBurns: true } : {}),
      ...(kind === 'video' ? { loop: true, playbackRate: 1 } : {}),
    };
    useStudio.getState().addInput(input, true);
    let savedToDisk = true;
    try {
      await putAsset(input.assetId!, file);
    } catch {
      savedToDisk = false;
      useStudio.getState().updateInput(input.id, (i) => ({ ...i, assetId: undefined }), false);
      if (!storageWarned) {
        storageWarned = true;
        toast('Media added for this session only. Browser storage is full or unavailable.', 'warn');
      }
    }
    try {
      const current = useStudio.getState().project.inputs.find((i) => i.id === input.id) ?? input;
      await attachBlobInput(current, file);
      added += 1;
      addedIds.push(input.id);
    } catch (err) {
      useStudio.getState().updateInput(input.id, { loadError: true }, false);
      toast(`Could not open ${file.name}: ${humanError(err)}`, 'error');
      if (savedToDisk && input.assetId) void deleteAsset(input.assetId).catch(() => undefined);
    }
  }
  if (added > 0) {
    const store = useStudio.getState();
    const last = store.project.inputs.find((i) => i.id === addedIds[addedIds.length - 1]);
    if (last) {
      store.setSelectedId(last.id);
      store.setPreview(last.id);
    }
    store.setRightTab('control');
    store.closeModal();
    toast(`${added} media ${added === 1 ? 'source' : 'sources'} added.`, 'success');
  }
}

export async function handleFiles(kind: FileKind, files: File[]): Promise<void> {
  if (files.length === 0) return;
  await addMediaEntries(files.map((file) => ({ kind, file })));
}

/** Adds files dropped onto the studio window. Each file is routed by its MIME type. */
export async function handleDroppedFiles(files: File[]): Promise<void> {
  const entries: MediaEntry[] = [];
  let skipped = 0;
  for (const file of files) {
    const mime = (file.type || '').toLowerCase();
    const kind: FileKind | null = mime.startsWith('video/')
      ? 'video'
      : mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('audio/')
          ? 'audio'
          : null;
    if (kind) entries.push({ kind, file });
    else skipped += 1;
  }
  if (entries.length === 0) {
    toast('No supported media files found. Drop video, image, or audio files.', 'warn');
    return;
  }
  await addMediaEntries(entries);
  if (skipped > 0) {
    toast(`${skipped} ${skipped === 1 ? 'file was' : 'files were'} skipped because the type is not supported.`, 'warn');
  }
}

export function duplicateInput(id: string): void {
  const store = useStudio.getState();
  const original = store.project.inputs.find((i) => i.id === id);
  if (!original) return;
  if (original.type === 'camera' || original.type === 'screen' || original.type === 'mic') {
    toast('Live captures cannot be duplicated. Add the device again instead.', 'warn');
    return;
  }
  const clone: InputDef = JSON.parse(JSON.stringify(original)) as InputDef;
  clone.id = uid(original.type);
  clone.name = `${original.name} copy`.slice(0, 80);
  clone.loading = false;
  clone.loadError = false;
  clone.replayNonce = original.type === 'replay' || original.type === 'video' ? 1 : undefined;
  clone.solo = false;

  store.insertInputAfter(id, clone);
  store.setSelectedId(clone.id);
  store.setRightTab('control');

  if (original.type === 'audio' && original.demoKind === 'pad') {
    attachSynthPad(clone);
  } else if (original.assetId) {
    void (async () => {
      try {
        const blob = await getAsset(original.assetId!);
        if (blob) {
          await attachBlobInput(clone, blob);
          useStudio.getState().updateInput(clone.id, { loading: false, loadError: false }, false);
        } else {
          useStudio.getState().updateInput(clone.id, { loading: false, loadError: true }, false);
        }
      } catch {
        useStudio.getState().updateInput(clone.id, { loading: false, loadError: true }, false);
      }
    })();
  }
  toast(`${original.name} duplicated.`, 'success');
}

export function removeInput(id: string): void {
  const store = useStudio.getState();
  const input = store.project.inputs.find((i) => i.id === id);
  if (!input) return;
  const otherReplayUser = store.project.inputs.some((i) => i.id !== id && i.replayClipId && i.replayClipId === input.replayClipId);

  if (input.type === 'replay' && input.replayClipId && !otherReplayUser) {
    engine.disposeReplayClip(input.replayClipId);
    useStudio.setState((s) => ({
      replay: { ...s.replay, clips: s.replay.clips.filter((c) => c.id !== input.replayClipId) },
    }));
  }
  detachMedia(id);
  store.removeInput(id);
  // The stored asset stays in IndexedDB while Undo or Redo can restore this input.
  // The store deletes it once it drops out of the undo/redo history.
  toast(`${input.name} removed.`, 'info');
}

function applyVideoPlayback(inputId: string): void {
  const input = useStudio.getState().project.inputs.find((i) => i.id === inputId);
  const video = getMediaRuntime(inputId)?.video;
  if (!input || input.type !== 'video' || !video) return;
  video.loop = input.loop !== false;
  try {
    video.playbackRate = Math.min(2, Math.max(0.25, input.playbackRate ?? 1));
  } catch {
    // The media element may not have metadata yet; attachBlobInput applies the value again.
  }
}

export function updateInput(id: string, patch: Partial<InputDef> | ((input: InputDef) => InputDef)): void {
  useStudio.getState().updateInput(id, patch);
  applyVideoPlayback(id);
}

export function reorderInput(dragId: string, overId: string): void {
  useStudio.getState().reorderInput(dragId, overId);
}

/** Reattaches media runtimes for inputs that an Undo or Redo restored or changed. */
function reconcileRuntimeAfterHistory(before: Map<string, InputDef>): void {
  const after = useStudio.getState().project.inputs;
  const afterIds = new Set(after.map((input) => input.id));
  // Inputs removed by this history step stop their media and release object URLs.
  for (const id of before.keys()) {
    if (!afterIds.has(id)) detachMedia(id);
  }
  for (const input of after) {
    if (input.type === 'video') applyVideoPlayback(input.id);
    const runtime = getMediaRuntime(input.id);
    if (input.type === 'audio' && input.demoKind === 'pad') {
      if (!runtime) attachSynthPad(input);
      continue;
    }
    if (input.type === 'camera' || input.type === 'screen' || input.type === 'mic') {
      // Capture streams cannot be restarted without another user gesture.
      if (!runtime && !input.loadError) useStudio.getState().updateInput(input.id, { loadError: true }, false);
      continue;
    }
    if (!input.assetId || runtime) continue;
    useStudio.getState().updateInput(input.id, { loading: true, loadError: false }, false);
    const assetId = input.assetId;
    void getAsset(assetId)
      .then(async (blob) => {
        const current = useStudio.getState().project.inputs.find((item) => item.id === input.id);
        if (!current || current.assetId !== assetId) return;
        if (!blob) {
          useStudio.getState().updateInput(input.id, { loading: false, loadError: true }, false);
          return;
        }
        try {
          await attachBlobInput(current, blob);
          const still = useStudio.getState().project.inputs.find((item) => item.id === input.id);
          if (still && still.assetId === assetId) {
            useStudio.getState().updateInput(input.id, { loading: false, loadError: false }, false);
          }
        } catch {
          useStudio.getState().updateInput(input.id, { loading: false, loadError: true }, false);
        }
      })
      .catch(() => {
        useStudio.getState().updateInput(input.id, { loading: false, loadError: true }, false);
      });
  }
  // A replay clip is disposed when its input is removed, so a restored replay input has no frames to play.
  const clips = useStudio.getState().replay.clips;
  for (const input of after) {
    if (input.type === 'replay' && input.replayClipId && !clips.some((clip) => clip.id === input.replayClipId) && !input.loadError) {
      useStudio.getState().updateInput(input.id, { loadError: true }, false);
    }
  }
}

export function undoEdit(): void {
  if (useStudio.getState().past.length === 0) return;
  const before = new Map(useStudio.getState().project.inputs.map((input) => [input.id, input]));
  useStudio.getState().undo();
  reconcileRuntimeAfterHistory(before);
}

export function redoEdit(): void {
  if (useStudio.getState().future.length === 0) return;
  const before = new Map(useStudio.getState().project.inputs.map((input) => [input.id, input]));
  useStudio.getState().redo();
  reconcileRuntimeAfterHistory(before);
}

// ------------------------------------------------------------------ overlays

export function overlaySlotClick(channel: number): void {
  const store = useStudio.getState();
  const existing = store.project.overlays[channel];
  if (existing) {
    store.toggleOverlay(channel);
    const input = store.project.inputs.find((i) => i.id === existing);
    toast(`Overlay ${channel + 1} ${store.project.overlayActive[channel] ? 'off' : 'on'}${input ? ` · ${input.name}` : ''}.`, 'info');
    return;
  }
  const previewId = store.project.previewId;
  if (!previewId) {
    toast('Queue a source in Preview first, then click an empty overlay slot to pin it.', 'warn');
    return;
  }
  const input = store.project.inputs.find((i) => i.id === previewId);
  if (!input) return;
  store.assignOverlay(previewId, channel);
  toast(`Overlay ${channel + 1} assigned to ${input.name}.`, 'success');
}

export function assignInputToOverlay(inputId: string, channel: number): void {
  const store = useStudio.getState();
  const input = store.project.inputs.find((i) => i.id === inputId);
  if (!input) return;
  store.assignOverlay(inputId, channel);
  toast(`${input.name} is on Overlay ${channel + 1}.`, 'success');
}

export function clearOverlayChannel(channel: number): void {
  useStudio.getState().clearOverlay(channel);
}

// ------------------------------------------------------------------- project

export function saveProjectFile(): void {
  const project = useStudio.getState().project;
  const blob = new Blob([serializeProject(project)], { type: 'application/json' });
  downloadBlob(blob, `${safeFileName(project.name)}.lumacast.json`);
  toast('Project saved. Browser media stays in this browser’s local asset store.', 'success');
}

export function pickProjectFile(): void {
  const chooser = document.createElement('input');
  chooser.type = 'file';
  chooser.accept = '.json,.lumacast.json,application/json';
  chooser.style.display = 'none';
  document.body.appendChild(chooser);
  const cleanup = () => chooser.remove();
  chooser.addEventListener(
    'change',
    () => {
      const file = chooser.files?.[0];
      cleanup();
      if (file) void loadProjectFile(file);
    },
    { once: true },
  );
  chooser.addEventListener('cancel', cleanup, { once: true });
  chooser.click();
}

export async function loadProjectFile(file: File): Promise<void> {
  const state = useStudio.getState();
  if (state.record.status === 'recording' || state.stream.status === 'live' || state.stream.status === 'connecting') {
    toast('Stop recording and streaming before opening another project.', 'warn');
    return;
  }
  let project;
  try {
    project = parseProjectFile(await file.text());
  } catch (err) {
    toast(humanError(err, 'Could not open that project file.'), 'error');
    return;
  }

  engine.completeTransitionNow();
  engine.disposeAllReplays();
  detachAllMedia();
  audioEngine.clearInputs();

  const inputsWithLoading = project.inputs.map((input) => (input.assetId ? { ...input, loading: true, loadError: false } : input));
  const hydratedProject = cleanProjectReferences({ ...project, inputs: inputsWithLoading });

  useStudio.setState((s) => ({
    project: hydratedProject,
    selectedId: hydratedProject.inputs[0]?.id ?? null,
    rightTab: 'audio',
    deckFilter: 'all',
    deckQuery: '',
    modal: null,
    contextMenu: null,
    cleanOutput: false,
    multiviewOpen: false,
    ftb: false,
    record: { status: 'idle', startedAt: null, paused: false, pausedAt: null },
    stream: { status: 'offline', startedAt: null, error: null, bitrateKbps: null },
    replay: { armed: false, markIn: null, markOut: null, clips: [] },
    toasts: s.toasts,
  }));
  useStudio.getState().resetHistory();

  for (const input of hydratedProject.inputs) {
    if (input.type === 'audio' && input.demoKind === 'pad') {
      attachSynthPad(input);
      continue;
    }
    if (!input.assetId) continue;
    try {
      const blob = await getAsset(input.assetId);
      if (blob) {
        await attachBlobInput(input, blob);
        useStudio.getState().updateInput(input.id, { loading: false, loadError: false }, false);
      } else {
        useStudio.getState().updateInput(input.id, { loading: false, loadError: true }, false);
      }
    } catch {
      useStudio.getState().updateInput(input.id, { loading: false, loadError: true }, false);
    }
  }

  const missing = useStudio.getState().project.inputs.filter((i) => i.loadError).length;
  if (missing > 0) {
    toast(`Project opened, but ${missing} media ${missing === 1 ? 'asset is' : 'assets are'} missing from this browser.`, 'warn');
  } else {
    toast(`Project “${hydratedProject.name}” opened.`, 'success');
  }
}

export function resetToDemoProject(): void {
  const state = useStudio.getState();
  if (state.record.status === 'recording' || state.stream.status === 'live' || state.stream.status === 'connecting') {
    toast('Stop recording and streaming before loading the demo production.', 'warn');
    return;
  }
  if (!window.confirm('Load the demo production? Unsaved changes and current inputs will be removed.')) return;
  engine.completeTransitionNow();
  engine.disposeAllReplays();
  detachAllMedia();
  audioEngine.clearInputs();
  useStudio.getState().resetAll();
  const pad = useStudio.getState().project.inputs.find((i) => i.type === 'audio' && i.demoKind === 'pad');
  if (pad) attachSynthPad(pad);
  toast('Demo production loaded.', 'success');
}

// ------------------------------------------------------------------ recording

let mediaRecorder: MediaRecorder | null = null;
let recordGuard: RecordingGuardState | null = null;
let recordEndReason: RecordingEndReason | null = null;
let recordStream: MediaStream | null = null;
let recordMime = 'video/webm';
let recordProjectName = 'recording';
let recordSessionId: string | null = null;
let recordChunkSeq = 0;
let recordTrackBindings: TrackEndedBinding[] = [];
let recordPersistChain: Promise<void> = Promise.resolve();
let recordStorageWarned = false;
let recordStopPending = false;
const recoveredSessionIds = new Set<string>();

function warnRecordStorageOnce(): void {
  if (recordStorageWarned) return;
  recordStorageWarned = true;
  toast('Crash backup for recordings is unavailable. Recording still works in this tab.', 'warn');
}

function persistChunk(sessionId: string, sequence: number, chunk: Blob): void {
  if (!recordingStorageAvailable()) return;
  recordPersistChain = recordPersistChain
    .then(() => appendStoredChunk(sessionId, sequence, chunk))
    .then(() => undefined)
    .catch(warnRecordStorageOnce);
}

function pickRecorderMime(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function startRecording(): void {
  if (mediaRecorder) return;
  if (typeof MediaRecorder === 'undefined') {
    toast('MediaRecorder is not supported in this browser, so recording is unavailable.', 'error');
    return;
  }
  void audioEngine.resume();
  const state = useStudio.getState();
  try {
    const videoStream = engine.captureProgramStream(state.project.settings.fps);
    const audioStream = audioEngine.getOutputStream();
    const tracks = [...videoStream.getVideoTracks(), ...(audioStream?.getAudioTracks() ?? [])];
    const mixed = new MediaStream(tracks);
    const mime = pickRecorderMime();
    const encoding = resolveEncoding(state.project.settings);
    let recorder: MediaRecorder;
    const options: MediaRecorderOptions = {
      videoBitsPerSecond: encoding.recordBitrateKbps * 1000,
      audioBitsPerSecond: 128_000,
    };
    if (mime) options.mimeType = mime;
    try {
      recorder = new MediaRecorder(mixed, options);
    } catch {
      recorder = new MediaRecorder(mixed);
    }
    const startedAt = Date.now();
    const guard = createRecordingGuard(startedAt);
    const sessionId = uid('rec');
    mediaRecorder = recorder;
    recordGuard = guard;
    recordEndReason = null;
    recordStream = mixed;
    recordChunkSeq = 0;
    recordMime = recorder.mimeType || mime || 'video/webm';
    recordProjectName = state.project.name || 'recording';
    recordSessionId = sessionId;
    recordPersistChain = Promise.resolve();
    recordStopPending = false;

    // Bind the recorder's output tracks and every live capture stream track before the first
    // chunk, so a device removal or a stopped capture is reported as an interruption and keeps
    // the recoverable part of the file. Calling track.stop() from the app does not fire `ended`.
    const sourceTracks = getLiveSourceTracks().filter((track) => !tracks.includes(track));
    recordTrackBindings = [...tracks, ...sourceTracks].map((track) =>
      bindTrackEnded(track, () => handleRecordingInterruption('track-ended')),
    );

    if (recordingStorageAvailable()) {
      const sessionInput = {
        id: sessionId,
        name: recordingFileName(recordProjectName, recordMime, startedAt, sessionId),
        projectName: recordProjectName,
        mime: recordMime,
        startedAt,
      };
      recordPersistChain = recordPersistChain
        .then(() => createStoredSession(sessionInput))
        .then(() => undefined)
        .catch(warnRecordStorageOnce);
    }

    recorder.ondataavailable = (event) => {
      if (!recordGuard || !addRecordingChunk(recordGuard, event.data)) return;
      const sequence = recordChunkSeq;
      recordChunkSeq += 1;
      persistChunk(sessionId, sequence, event.data);
    };
    recorder.onerror = () => handleRecordingInterruption('error');
    recorder.onstop = () => finalizeRecording(recordEndReason ?? 'stop');
    recorder.start(1000);
    useStudio.getState().setRecord({ status: 'recording', startedAt, paused: false, pausedAt: null });
    toast('Recording started — Program video and the master mix are being captured.', 'success');
  } catch (err) {
    cleanupRecordStream();
    recordGuard = null;
    recordEndReason = null;
    recordSessionId = null;
    toast(`Could not start recording: ${humanError(err)}`, 'error');
  }
}

/** Stops a failing or ended recording after flushing the encoder, keeping every collected chunk. */
function handleRecordingInterruption(reason: RecordingEndReason): void {
  if (!mediaRecorder || !recordGuard || recordGuard.finalized) return;
  if (!recordEndReason) recordEndReason = reason;
  const recorder = mediaRecorder;
  if (reason === 'track-ended') {
    toast('A recording source ended. The recoverable part of the recording is being saved.', 'warn');
  } else {
    toast('The recorder reported a media error. The recoverable part of the recording is being saved.', 'error');
  }
  // Wait for the encoder flush so the final data chunk is included before finalizing.
  void flushRecorder(recorder, 400).then(() => {
    if (recordGuard && !recordGuard.finalized) finalizeRecording(recordEndReason ?? reason);
  });
}

function cleanupRecordStream(): void {
  recordStopPending = false;
  for (const binding of recordTrackBindings) binding.detach();
  recordTrackBindings = [];
  if (recordStream) {
    recordStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // already stopped
      }
    });
  }
  recordStream = null;
  mediaRecorder = null;
}

function finalizeRecording(reason: RecordingEndReason): void {
  const guard = recordGuard;
  if (!guard) return;
  const mime = recordMime;
  const projectName = recordProjectName;
  const sessionId = recordSessionId;
  const outcome = finalizeRecordingGuard(guard, reason, Date.now(), mime);
  if (outcome.status === 'duplicate') return;
  cleanupRecordStream();
  recordGuard = null;
  recordEndReason = null;
  recordSessionId = null;
  useStudio.getState().setRecord({ status: 'idle', startedAt: null, paused: false, pausedAt: null });
  if (outcome.status === 'empty') {
    if (sessionId) {
      recordPersistChain = recordPersistChain
        .then(() => discardStoredSession(sessionId))
        .catch(() => undefined);
    }
    if (outcome.interrupted) toast('The recording stopped before any data was saved.', 'warn');
    else toast('Recording produced no data.', 'warn');
    return;
  }
  const { blob, durationSec, interrupted } = outcome;
  const baseName = recordingFileName(projectName, mime, Date.now(), uid('rec'));
  const name = interrupted ? interruptedFileName(baseName) : baseName;
  const url = URL.createObjectURL(blob);
  const clip: RecordingClip = {
    id: uid('rec'),
    name,
    url,
    blob,
    size: blob.size,
    duration: durationSec,
    createdAt: Date.now(),
    mime: blob.type,
    ...(sessionId ? { storedSessionId: sessionId } : {}),
    ...(interrupted ? { interrupted: true } : {}),
  };
  useStudio.getState().addRecording(clip);
  downloadBlob(blob, name);
  if (sessionId) {
    // An interrupted clip keeps its chunks in browser storage until the user deletes it, so a
    // later reload can rebuild it again. A complete clip drops its encoder chunks right away.
    const descriptor = interrupted
      ? { status: 'interrupted' as const, durationSec, name, mime: blob.type }
      : { status: 'complete' as const, durationSec, name, mime: blob.type };
    recordPersistChain = recordPersistChain
      .then(() => markStoredSession(sessionId, descriptor, !interrupted))
      .catch(() => undefined);
  }
  if (interrupted) {
    toast('Recording was interrupted. The recoverable file downloaded and stays listed in Recordings.', 'warn');
  } else {
    toast('Recording saved. The file downloaded and is available in Recordings.', 'success');
  }
}

export function stopRecording(): void {
  // A second click while the encoder is flushing must not finalize early: MediaRecorder.stop()
  // marks the recorder inactive at once but emits the last dataavailable and stop events later.
  if (recordStopPending) return;
  if (!recordGuard || recordGuard.finalized) return;
  if (recordEndReason === null) recordEndReason = 'stop';
  const stopReason = recordEndReason;
  const recorder = mediaRecorder;
  if (!recorder) {
    finalizeRecording(stopReason);
    return;
  }
  recordStopPending = true;
  if (recorder.state !== 'inactive') {
    try {
      recorder.stop();
    } catch {
      recordStopPending = false;
      finalizeRecording(stopReason);
      return;
    }
  }
  // Wait for the recorder's own stop event; if the browser never sends it, finish anyway.
  setTimeout(() => {
    if (recordGuard && !recordGuard.finalized && recordStopPending) {
      recordStopPending = false;
      finalizeRecording(stopReason);
    }
  }, 1500);
}

/** Pauses the active recording without closing the file. */
export function pauseRecording(): void {
  const recorder = mediaRecorder;
  const guard = recordGuard;
  if (!recorder || !guard || recorder.state !== 'recording') return;
  try {
    recorder.pause();
  } catch {
    toast('Could not pause the recording.', 'error');
    return;
  }
  const pausedAt = pauseRecordingGuard(guard, Date.now());
  if (pausedAt === null) return;
  useStudio.getState().setRecord({ paused: true, pausedAt });
  toast('Recording paused. Resume from the footer or Recordings when ready.', 'info');
}

/** Resumes a paused recording into the same file. */
export function resumeRecording(): void {
  const recorder = mediaRecorder;
  const guard = recordGuard;
  if (!recorder || !guard || recorder.state !== 'paused') return;
  try {
    recorder.resume();
  } catch {
    toast('Could not resume the recording.', 'error');
    return;
  }
  resumeRecordingGuard(guard, Date.now());
  useStudio.getState().setRecord({ startedAt: guard.startedAt, paused: false, pausedAt: null });
  toast('Recording resumed.', 'info');
}

export function toggleRecordingPause(): void {
  const state = useStudio.getState().record;
  if (state.status !== 'recording') return;
  if (state.paused) resumeRecording();
  else pauseRecording();
}

export function toggleRecording(): void {
  if (useStudio.getState().record.status === 'recording') stopRecording();
  else startRecording();
}

export function downloadRecording(clip: RecordingClip): void {
  downloadBlob(clip.blob, clip.name);
}

/** Removes a clip from the library and drops its stored recovery session, if any. */
export function deleteRecording(clip: RecordingClip): void {
  useStudio.getState().removeRecording(clip.id);
  if (clip.storedSessionId && recordingStorageAvailable()) {
    recoveredSessionIds.delete(clip.storedSessionId);
    const sessionId = clip.storedSessionId;
    recordPersistChain = recordPersistChain
      .then(() => discardStoredSession(sessionId))
      .catch(() => undefined);
  }
}

export async function addRecordingAsInput(clip: RecordingClip): Promise<void> {
  const input: InputDef = {
    id: uid('video'),
    type: 'video',
    name: clip.name.replace(/\.[^.]+$/, '').slice(0, 60),
    fileName: clip.name,
    hasAudio: true,
    volume: 0.85,
    muted: false,
    ...(clip.size < 380 * 1024 * 1024 ? { assetId: uid('asset') } : {}),
  };
  useStudio.getState().addInput(input, true);
  useStudio.getState().setPreview(input.id);
  useStudio.getState().setSelectedId(input.id);
  useStudio.getState().setRightTab('control');
  useStudio.getState().closeModal();
  if (input.assetId) {
    try {
      await putAsset(input.assetId, clip.blob);
    } catch {
      useStudio.getState().updateInput(input.id, { assetId: undefined }, false);
    }
  }
  try {
    const current = useStudio.getState().project.inputs.find((i) => i.id === input.id) ?? input;
    await attachBlobInput(current, clip.blob);
    toast('Recording added as a video input.', 'success');
  } catch (err) {
          useStudio.getState().updateInput(input.id, { loadError: true }, false);
    toast(`Could not load the recording: ${humanError(err)}`, 'error');
  }
}

/** Loads interrupted recordings that a reload or crash left in browser storage. */
export async function recoverStoredRecordings(): Promise<void> {
  if (!recordingStorageAvailable()) return;
  let sessions: Awaited<ReturnType<typeof listRecoverableStoredSessions>>;
  try {
    sessions = await listRecoverableStoredSessions();
  } catch {
    return;
  }
  let recovered = 0;
  for (const session of sessions) {
    // Creator export sessions recover in the Creator panel with interrupted provenance.
    if (session.id.startsWith('creator-')) continue;
    if (session.id === recordSessionId || recoveredSessionIds.has(session.id)) continue;
    try {
      const blob = await readStoredRecordingBlob(session);
      if (!blob) {
        await discardStoredSession(session.id).catch(() => undefined);
        continue;
      }
      const duration = session.durationSec && session.durationSec > 0
        ? session.durationSec
        : Math.max(0.1, (session.updatedAt - session.startedAt) / 1000);
      const name = interruptedFileName(session.name.replace(/-interrupted(\.[a-z0-9]+)$/i, '$1'));
      const clip: RecordingClip = {
        id: uid('rec'),
        name,
        url: URL.createObjectURL(blob),
        blob,
        size: blob.size,
        duration,
        createdAt: Date.now(),
        mime: blob.type || session.mime.split(';')[0] || 'video/webm',
        interrupted: true,
        recovered: true,
        storedSessionId: session.id,
      };
      useStudio.getState().addRecording(clip);
      recoveredSessionIds.add(session.id);
      // Keep the chunks: a second reload must be able to rebuild the clip until the user deletes it.
      await markStoredSession(session.id, { status: 'recovered' }, false);
      recovered += 1;
    } catch {
      // Keep the stored session for a later retry instead of deleting recoverable media.
    }
  }
  if (recovered > 0) {
    toast(
      `Recovered ${recovered} interrupted ${recovered === 1 ? 'recording' : 'recordings'} from browser storage. Open Recordings to download or reuse.`,
      'info',
    );
  }
}

// ------------------------------------------------------------------- replay

export function toggleReplayArm(): void {
  const state = useStudio.getState();
  if (state.replay.armed) {
    state.setReplayArmed(false);
    state.setReplayMarks(null, null);
    toast('Replay buffer disarmed. Buffered frames were cleared.', 'info');
  } else {
    void audioEngine.resume();
    state.setReplayArmed(true);
    state.setReplayMarks(null, null);
    state.setRightTab('replay');
    toast('Replay buffer armed — capturing the Program feed continuously.', 'success');
  }
}

export function markReplayIn(): void {
  const state = useStudio.getState();
  if (!state.replay.armed) {
    toast('Arm the replay buffer before marking an event.', 'warn');
    return;
  }
  state.setReplayMarks(engine.nowSeconds(), null);
  toast('Mark in set. Mark out when the play ends.', 'info');
}

export function markReplayOut(): void {
  const state = useStudio.getState();
  if (!state.replay.armed) {
    toast('Arm the replay buffer before marking an event.', 'warn');
    return;
  }
  const now = engine.nowSeconds();
  const markIn = state.replay.markIn;
  if (markIn != null && now - markIn < 0.35) {
    toast('Mark out is too close to mark in. Wait a moment, then mark out.', 'warn');
    return;
  }
  state.setReplayMarks(markIn, now);
  toast('Mark out set. Create the replay clip when ready.', 'info');
}

export function clearReplayMarks(): void {
  useStudio.getState().setReplayMarks(null, null);
}

export function createReplayEvent(presetSeconds?: number): void {
  const state = useStudio.getState();
  if (!state.replay.armed) {
    toast('Arm the replay buffer first.', 'warn');
    return;
  }
  const usingPreset = presetSeconds != null;
  const result = engine.createReplayClip(
    usingPreset
      ? { presetSeconds }
      : { markIn: state.replay.markIn, markOut: state.replay.markOut, presetSeconds: 10 },
  );
  if (!result) {
    toast('Not enough replay frames yet. Keep the buffer armed for a few seconds, then try again.', 'warn');
    return;
  }
  const input: InputDef = {
    id: uid('replay'),
    type: 'replay',
    name: result.meta.name,
    hasAudio: false,
    volume: 1,
    muted: false,
    replayClipId: result.meta.id,
    replaySpeed: result.meta.speed,
    replayNonce: 1,
  };
  const store = useStudio.getState();
  const previousClips = store.replay.clips;
  store.addReplayMeta(result.meta, input);
  const keptClipIds = new Set(useStudio.getState().replay.clips.map((clip) => clip.id));
  for (const oldClip of previousClips) {
    if (!keptClipIds.has(oldClip.id)) engine.disposeReplayClip(oldClip.id);
  }
  store.setReplayMarks(null, null);
  store.setRightTab('replay');
  toast(`${result.meta.name} ready · ${result.meta.duration.toFixed(1)}s at ${result.meta.speed}× in the event list.`, 'success');
}

export function queueReplayEvent(clipId: string): void {
  const store = useStudio.getState();
  const input = store.project.inputs.find((i) => i.replayClipId === clipId);
  if (!input) {
    toast('That replay clip is no longer available.', 'warn');
    return;
  }
  store.updateInput(input.id, (i) => ({ ...i, replayNonce: (i.replayNonce ?? 0) + 1 }), false);
  store.setPreview(input.id);
  store.setSelectedId(input.id);
  toast(`${input.name} queued in Preview.`, 'info');
}

export function takeReplayEventLive(clipId: string): void {
  const store = useStudio.getState();
  const input = store.project.inputs.find((i) => i.replayClipId === clipId);
  if (!input) {
    toast('That replay clip is no longer available.', 'warn');
    return;
  }
  store.setPreview(input.id);
  queuePreview(input.id);
  cutToProgram();
}

// ------------------------------------------------------------------ streaming

let peer: RTCPeerConnection | null = null;
let resourceUrl: string | null = null;
let streamTracks: MediaStream | null = null;
let streamToken = '';
let streamStatsTimer: number | null = null;
let streamReconnectTimer: number | null = null;
let lastStreamBytes: number | null = null;
let lastStreamTime = 0;
let streamAttempt = 0;

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    pc.addEventListener('icegatheringstatechange', onChange);
    window.setTimeout(finish, timeoutMs);
  });
}

type PeerWaitResult = 'connected' | 'failed' | 'timeout';

function waitForPeerConnected(pc: RTCPeerConnection, timeoutMs: number): Promise<PeerWaitResult> {
  const probe = (): PeerWaitResult | null => {
    if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      return 'connected';
    }
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
      return 'failed';
    }
    return null;
  };
  return new Promise((resolve) => {
    const immediate = probe();
    if (immediate) {
      resolve(immediate);
      return;
    }
    let settled = false;
    let timer = 0;
    const finish = (result: PeerWaitResult) => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('connectionstatechange', onChange);
      pc.removeEventListener('iceconnectionstatechange', onChange);
      window.clearTimeout(timer);
      resolve(result);
    };
    const onChange = () => {
      const result = probe();
      if (result) finish(result);
    };
    timer = window.setTimeout(() => finish('timeout'), timeoutMs);
    pc.addEventListener('connectionstatechange', onChange);
    pc.addEventListener('iceconnectionstatechange', onChange);
  });
}

function cleanupStreamResources(): void {
  if (streamStatsTimer != null) {
    window.clearTimeout(streamStatsTimer);
    streamStatsTimer = null;
  }
  if (streamReconnectTimer != null) {
    window.clearTimeout(streamReconnectTimer);
    streamReconnectTimer = null;
  }
  const pc = peer;
  peer = null;
  if (pc) {
    try {
      pc.onconnectionstatechange = null;
      pc.close();
    } catch {
      // ignore
    }
  }
  if (streamTracks) {
    streamTracks.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });
  }
  streamTracks = null;
  lastStreamBytes = null;
  lastStreamTime = 0;
}

async function pollStreamStats(pc: RTCPeerConnection): Promise<void> {
  if (peer !== pc) return;
  try {
    const stats = await pc.getStats();
    let bytes = 0;
    stats.forEach((report) => {
      if (report.type === 'outbound-rtp' && typeof report.bytesSent === 'number') {
        const kind = (report as RTCOutboundRtpStreamStats).kind;
        if (kind === 'video') bytes += report.bytesSent;
      }
    });
    const now = performance.now();
    if (lastStreamBytes != null && now > lastStreamTime) {
      const kbps = Math.round(((bytes - lastStreamBytes) * 8) / ((now - lastStreamTime) / 1000) / 1000);
      useStudio.getState().setStream({ bitrateKbps: Math.max(0, kbps) });
    }
    lastStreamBytes = bytes;
    lastStreamTime = now;
  } catch {
    // Stats are informative only.
  }
  if (peer === pc && useStudio.getState().stream.status === 'live') {
    streamStatsTimer = window.setTimeout(() => void pollStreamStats(pc), 1000);
  }
}

export async function startStream(endpoint: string, token: string): Promise<void> {
  const current = useStudio.getState().stream;
  if (current.status === 'live' || current.status === 'connecting') return;
  const attempt = ++streamAttempt;
  const setStream = (patch: Partial<typeof current>) => useStudio.getState().setStream(patch);

  setStream({ status: 'connecting', error: null, bitrateKbps: null, startedAt: null });
  try {
    const trimmedEndpoint = endpoint.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmedEndpoint);
    } catch {
      throw new Error('Enter a valid WHIP endpoint URL (https://…).');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('The WHIP endpoint must use http:// or https://.');
    }
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not available in this browser, so WHIP streaming cannot start.');
    }

    void audioEngine.resume();
    const state = useStudio.getState();
    const videoStream = engine.captureProgramStream(state.project.settings.fps);
    const audioStream = audioEngine.getOutputStream();
    const tracks = [...videoStream.getVideoTracks(), ...(audioStream?.getAudioTracks() ?? [])];
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      bundlePolicy: 'max-bundle',
    });
    peer = pc;
    streamToken = token.trim();
    resourceUrl = null;
    streamTracks = new MediaStream(tracks);
    tracks.forEach((track) => pc.addTrack(track, streamTracks!));
    const streamCap = resolveEncoding(state.project.settings).streamMaxBitrateKbps;
    if (streamCap > 0) {
      const videoSender = pc.getSenders().find((sender) => sender.track?.kind === 'video');
      if (videoSender) {
        try {
          const params = videoSender.getParameters();
          if (params.encodings.length > 0) {
            params.encodings[0].maxBitrate = streamCap * 1000;
            await videoSender.setParameters(params);
          }
        } catch {
          // Some browsers refuse bitrate limits; keep the stream running with their default.
        }
      }
    }

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, 3000);
    if (streamAttempt !== attempt) {
      cleanupStreamResources();
      return;
    }
    const sdp = pc.localDescription?.sdp ?? offer.sdp ?? '';
    const headers: Record<string, string> = { 'Content-Type': 'application/sdp' };
    if (streamToken) headers.Authorization = `Bearer ${streamToken}`;

    let response: Response;
    try {
      response = await fetch(trimmedEndpoint, { method: 'POST', headers, body: sdp });
    } catch {
      throw new Error('Could not reach the WHIP endpoint. Check the URL, the token, and whether the provider allows browser (CORS) requests.');
    }
    if (streamAttempt !== attempt) {
      cleanupStreamResources();
      return;
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 180);
      throw new Error(`The ingest server rejected the stream (HTTP ${response.status})${detail ? `: ${detail}` : '.'}`);
    }
    const answerSdp = await response.text();
    if (!answerSdp.includes('v=0')) throw new Error('The ingest server did not return a valid SDP answer.');
    const location = response.headers.get('Location');
    if (location) {
      try {
        resourceUrl = new URL(location, parsed).href;
      } catch {
        resourceUrl = location;
      }
    }
    if (streamAttempt !== attempt) {
      cleanupStreamResources();
      return;
    }
    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    // The WHIP resource exists now, but stay in "connecting" until ICE actually carries media.
    const connection = await waitForPeerConnected(pc, 15000);
    if (streamAttempt !== attempt) {
      cleanupStreamResources();
      return;
    }
    if (connection === 'timeout') {
      throw new Error('The ingest server accepted the stream, but WebRTC did not connect in time. Check your network or firewall for UDP/ICE (STUN/TURN) access, then try again.');
    }
    if (connection !== 'connected') {
      throw new Error('The ingest server accepted the stream, but the WebRTC connection failed. Check your network and try again.');
    }
    setStream({ status: 'live', startedAt: Date.now(), error: null, bitrateKbps: null });
    lastStreamBytes = null;
    lastStreamTime = performance.now();
    void pollStreamStats(pc);
    pc.onconnectionstatechange = () => {
      if (peer !== pc) return;
      const cs = pc.connectionState;
      if (cs === 'connected') {
        if (streamReconnectTimer != null) {
          window.clearTimeout(streamReconnectTimer);
          streamReconnectTimer = null;
        }
        return;
      }
      if (cs === 'failed' || cs === 'closed') {
        if (streamReconnectTimer != null) {
          window.clearTimeout(streamReconnectTimer);
          streamReconnectTimer = null;
        }
        useStudio.getState().pushToast('The live stream connection was lost.', 'error');
        void stopStream(true);
        return;
      }
      if (cs === 'disconnected' && streamReconnectTimer == null) {
        streamReconnectTimer = window.setTimeout(() => {
          streamReconnectTimer = null;
          if (peer === pc && pc.connectionState !== 'connected') {
            useStudio.getState().pushToast('The live stream connection was lost.', 'error');
            void stopStream(true);
          }
        }, 6000);
      }
    };
    toast('You are live. Program video and mix audio are being sent to the WHIP endpoint.', 'success');
  } catch (err) {
    cleanupStreamResources();
    if (streamAttempt === attempt) {
      const message = humanError(err, 'Could not start the stream.');
      setStream({ status: 'error', error: message, startedAt: null, bitrateKbps: null });
      toast(message, 'error');
    }
  }
}

export async function stopStream(silent = false): Promise<void> {
  streamAttempt += 1;
  const resUrl = resourceUrl;
  const token = streamToken;
  resourceUrl = null;
  cleanupStreamResources();
  if (resUrl) {
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      await fetch(resUrl, { method: 'DELETE', headers });
    } catch {
      // Some providers expire the WHIP resource immediately or omit CORS for DELETE.
    }
  }
  useStudio.getState().setStream({ status: 'offline', startedAt: null, error: null, bitrateKbps: null });
  if (!silent) useStudio.getState().pushToast('Stream stopped.', 'info');
}

// Re-export for components that only need the media runtime for diagnostics.
export { getMediaRuntime };
