import type { CaptionCue, ExportReceipt, InputDef, Project, TimelineClip } from '../types';
import { probeMediaBlob } from './mediaProbe';
import type { ProbedMedia } from './mediaProbe';
import { audioEngine } from '../audio/AudioEngine';
import { attachBlobInput, getMediaRuntime } from './media';
import { getAsset } from './idb';
import { normalizeTimeline, timelineDuration } from './timeline';
import { validateCaptions } from './captions';
import { buildExportReceipt, downloadBlob, downloadText, sha256Hex } from './receipts';
import {
  appendStoredChunk,
  createStoredSession,
  discardStoredSession,
  listRecoverableStoredSessions,
  markStoredSession,
  readStoredRecordingBlob,
} from './recordingStore';
import { TimelineEngine } from '../engine/TimelineEngine';
import { clearExportAttempt, clearExportAttemptsExcept, newExportAttempt, saveExportAttempt } from './creatorPersistence';

export interface CreatorExportProgress {
  phase: 'preparing' | 'recording' | 'finalizing';
  frame: number;
  totalFrames: number;
  elapsedSeconds: number;
}

export interface CreatorExportResult {
  blob: Blob;
  receipt: ExportReceipt;
  fileName: string;
  receiptFileName: string;
  sessionId: string;
}

export interface CreatorRecoveryResult {
  blob: Blob;
  receipt: ExportReceipt;
  fileName: string;
  receiptFileName: string;
  sessionId: string;
}

const AUDIO_WAIT_MS = 1500;

function waitForMedia(input: InputDef): Promise<void> {
  return new Promise((resolve) => {
    const runtime = getMediaRuntime(input.id);
    const element = input.type === 'audio' ? runtime?.audio : runtime?.video;
    if (!element || element.readyState >= 2) {
      resolve();
      return;
    }
    const done = () => {
      cleanup();
      resolve();
    };
    const timer = window.setTimeout(done, AUDIO_WAIT_MS);
    const cleanup = () => {
      window.clearTimeout(timer);
      element.removeEventListener('canplay', done);
      element.removeEventListener('loadeddata', done);
    };
    element.addEventListener('canplay', done);
    element.addEventListener('loadeddata', done);
  });
}

/** Re-attaches persisted media for timeline clips after a project reload and waits for decoding. */
export async function prepareTimelineMedia(project: Project, clips: TimelineClip[]): Promise<void> {
  const ids = new Set(clips.map((clip) => clip.inputId));
  for (const input of project.inputs) {
    if (!ids.has(input.id) || !input.assetId) continue;
    if (input.type === 'audio' && input.demoKind === 'pad') continue;
    const runtime = getMediaRuntime(input.id);
    const attached =
      input.type === 'image'
        ? Boolean(runtime?.image)
        : input.type === 'audio'
          ? Boolean(runtime?.audio)
          : Boolean(runtime?.video);
    if (attached) continue;
    const blob = await getAsset(input.assetId).catch(() => undefined);
    if (blob) await attachBlobInput(input, blob).catch(() => undefined);
  }
  const required = project.inputs.filter((input) => ids.has(input.id));
  await Promise.all(required.map(waitForMedia));
  for (const clip of clips) {
    const input = project.inputs.find((item) => item.id === clip.inputId);
    if (!input) throw new Error(`Timeline clip references missing input ${clip.inputId}`);
    if (input.type === 'audio' && input.demoKind === 'pad') continue;
    if (input.type === 'video' || input.type === 'replay') {
      const media = getMediaRuntime(input.id)?.video;
      if (!media || media.readyState < 2) throw new Error(`Media is unavailable for ${input.name}; relink or re-import it`);
    } else if (input.type === 'audio') {
      const media = getMediaRuntime(input.id)?.audio;
      if (!media || media.readyState < 2) throw new Error(`Media is unavailable for ${input.name}; relink or re-import it`);
    } else if (input.type === 'image') {
      const image = getMediaRuntime(input.id)?.image;
      if (!image || !image.complete || image.naturalWidth === 0) {
        throw new Error(`Image is unavailable for ${input.name}; relink or re-import it`);
      }
    }
  }
}

export function canExportTimeline(project: Project): { ok: boolean; reason?: string } {
  return canExportCreatorData(project.creator?.timeline ?? [], project.creator?.captions ?? [], project.creator?.captionLanguages ?? []);
}

/** Same export gate for callers that already hold the timeline and caption arrays. */
export function canExportCreatorData(
  timeline: TimelineClip[],
  captions: CaptionCue[],
  captionLanguages: string[],
): { ok: boolean; reason?: string } {
  const clips = normalizeTimeline(timeline);
  if (!clips.length) return { ok: false, reason: 'Add at least one clip to the timeline' };
  const duration = timelineDuration(clips);
  if (!(duration > 0)) return { ok: false, reason: 'Timeline duration is zero' };
  const qa = validateCaptions(captions, captionLanguages, duration);
  if (qa.errors > 0) return { ok: false, reason: `Fix ${qa.errors} caption/localization issue${qa.errors === 1 ? '' : 's'} before export` };
  return { ok: true };
}

function chooseMime(): string {
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) return 'video/webm;codecs=vp9,opus';
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) return 'video/webm;codecs=vp8,opus';
  return 'video/webm';
}

function fileBase(name: string, fallback: string): string {
  return name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || fallback;
}

function totalFramesEstimate(clips: TimelineClip[], fps: number): number {
  return Math.max(1, Math.ceil(timelineDuration(clips) * fps));
}

export function findClipForTime(clips: TimelineClip[], time: number): TimelineClip | undefined {
  return normalizeTimeline(clips).find((clip) => time >= clip.start && time < clip.start + clip.duration);
}

interface TerminalOptions {
  status: 'failed' | 'cancelled';
}

export function creatorReceiptFileName(fileName: string): string {
  return `${fileName.replace(/\.webm$/i, '')}.receipt.json`;
}

/**
 * Exports a creator timeline to a real WebM file by playing imported media into a
 * canvas+audio MediaStream. The receipt is computed from the produced blob bytes,
 * and chunks are persisted so an interrupted export can be recovered with explicit
 * interrupted provenance.
 */
export async function exportCreatorTimeline(
  project: Project,
  clips: TimelineClip[],
  onProgress?: (progress: CreatorExportProgress) => void,
  preferredMime?: string,
  options: { signal?: AbortSignal } = {},
): Promise<CreatorExportResult> {
  const normalized = normalizeTimeline(clips);
  const duration = timelineDuration(normalized);
  if (!normalized.length || !(duration > 0)) throw new Error('Nothing to export');
  const throwIfCancelled = () => {
    if (options.signal?.aborted) throw new DOMException('Export cancelled by user', 'AbortError');
  };
  throwIfCancelled();
  const creator = project.creator;
  const captions = creator?.captions ?? [];
  const qa = validateCaptions(captions, creator?.captionLanguages ?? [], duration);
  if (qa.errors > 0) throw new Error(`Caption QA failed with ${qa.errors} error(s)`);

  onProgress?.({ phase: 'preparing', frame: 0, totalFrames: Math.ceil(duration * project.settings.fps), elapsedSeconds: 0 });
  await prepareTimelineMedia(project, normalized);
  audioEngine.ensure();
  await audioEngine.resume().catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = project.settings.width;
  canvas.height = project.settings.height;
  const stream = canvas.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  const audioTracks = audioEngine.getOutputStream()?.getAudioTracks() ?? [];
  for (const track of audioTracks) stream.addTrack(track);

  const mimeType = preferredMime && MediaRecorder.isTypeSupported(preferredMime) ? preferredMime : chooseMime();
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 });
  let cancelTimeline: (() => void) | null = null;
  const chunks: Blob[] = [];
  const chunkWrites = new Set<Promise<void>>();
  const trackChunkWrite = (write: Promise<void>) => {
    chunkWrites.add(write);
    void write.finally(() => chunkWrites.delete(write));
  };
  const flushChunkWrites = async () => {
    await Promise.allSettled([...chunkWrites]);
  };
  let chunkCount = 0;
  let totalBytes = 0;
  const startedAt = Date.now();
  const sessionId = `creator-${startedAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const activeLanguage = creator?.activeCaptionLanguage || captions[0]?.lang || 'en';

  await createStoredSession({
    id: sessionId,
    name: `${fileBase(project.name, 'creator')}-${startedAt}.webm`,
    projectName: project.name,
    mime: mimeType,
    startedAt,
    creator: {
      fps: project.settings.fps,
      clipCount: normalized.length,
      captionCueCount: captions.length,
      captionLanguages: [...(creator?.captionLanguages ?? [])],
      activeCaptionLanguage: activeLanguage,
      expectedDurationSeconds: duration,
    },
  }).catch(() => undefined);
  await saveExportAttempt(
    newExportAttempt({
      sessionId,
      project,
      startedAt,
      mimeType,
      status: 'recording',
      reason: 'Export in progress',
    }),
  ).catch(() => undefined);

  const persistTerminalAttempt = async (status: TerminalOptions['status'], error: unknown) => {
    await flushChunkWrites();
    const reason = error instanceof Error ? error.message : 'Export did not finish';
    await saveExportAttempt(
      newExportAttempt({ sessionId, project, startedAt, mimeType, status, reason, chunkCount, totalBytes }),
    ).catch(() => undefined);
  };
  const markInterrupted = async () => {
    await flushChunkWrites();
    await markStoredSession(sessionId, { status: 'interrupted', name: `${fileBase(project.name, 'creator')}-interrupted.webm` }, false).catch(
      () => undefined,
    );
  };

  let cancelRequested = false;
  let stopRecorder: () => void = () => undefined;
  const stopTracks = () => {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // already stopped
      }
    });
  };

  const engine = new TimelineEngine(project, {
    canvas,
    width: canvas.width,
    height: canvas.height,
    fps: project.settings.fps,
    captions,
    captionLanguage: activeLanguage,
    onEnded: () => finishedResolve?.(),
    onRendered: () => {
      if (recorder.state === 'recording') videoTrack?.requestFrame();
    },
  });
  engine.setClips(normalized);

  let finishedResolve: (() => void) | null = null;
  const timelineDone = new Promise<void>((resolve) => {
    finishedResolve = resolve;
  });

  const cancel = () => {
    if (cancelRequested) return;
    cancelRequested = true;
    if (recorder.state === 'recording' || recorder.state === 'paused') {
      try {
        recorder.requestData();
      } catch {
        // No buffered data.
      }
      stopRecorder();
    }
    cancelTimeline?.();
  };
  options.signal?.addEventListener('abort', cancel, { once: true });

  let sequence = 0;
  const stoppedPromise = new Promise<Blob>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      if (error !== undefined) reject(error);
      else resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.ondataavailable = (event) => {
      if (event.data.size <= 0) return;
      chunks.push(event.data);
      chunkCount += 1;
      totalBytes += event.data.size;
      const current = sequence++;
      trackChunkWrite(
        appendStoredChunk(sessionId, current, event.data)
          .then(() => undefined)
          .catch(() => undefined),
      );
    };
    recorder.onerror = () => {
      finish(new Error('MediaRecorder failed during creator export'));
    };
    recorder.onstop = () => finish();
  });
  stopRecorder = () => {
    try {
      recorder.stop();
    } catch {
      recorder.onerror?.(new Event('error') as ErrorEvent);
    }
  };

  cancelTimeline = () => {
    engine.pause();
    finishedResolve?.();
  };
  if (cancelRequested || options.signal?.aborted) {
    await markInterrupted();
    const error = new DOMException('Export cancelled by user', 'AbortError');
    await persistTerminalAttempt('cancelled', error);
    options.signal?.removeEventListener('abort', cancel);
    stopTracks();
    throw error;
  }

  const fps = project.settings.fps;
  const progressTimer = window.setInterval(() => {
    onProgress?.({
      phase: 'recording',
      frame: Math.min(totalFramesEstimate(normalized, fps), Math.floor(((Date.now() - startedAt) / 1000) * fps)),
      totalFrames: totalFramesEstimate(normalized, fps),
      elapsedSeconds: (Date.now() - startedAt) / 1000,
    });
  }, 250);

  try {
    // Prime the first source before capture so audio does not start behind video.
    engine.seek(0);
    await engine.startAudio();
    engine.pause();
    // Render before recorder.start() so the manual-capture track has a frame
    // available immediately, then wait for the recorder to enter recording state.
    engine.renderFrame();
    videoTrack?.requestFrame();
    await new Promise<void>((resolve) => {
      if (recorder.state === 'recording') {
        resolve();
        return;
      }
      const onRecording = () => {
        recorder.removeEventListener('start', onRecording);
        resolve();
      };
      recorder.addEventListener('start', onRecording, { once: true });
      try {
        recorder.start(500);
      } catch {
        resolve();
      }
      window.setTimeout(() => {
        recorder.removeEventListener('start', onRecording);
        resolve();
      }, 1000);
    });
    engine.renderFrame();
    videoTrack?.requestFrame();
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      void timelineDone.then(finish);
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        engine.pause();
        reject(new Error('Timeline playback did not finish before the export deadline. Partial media was retained for recovery.'));
      }, Math.ceil((duration + 5) * 1000));
      engine.play();
    });
  } catch (error) {
    engine.pause();
    if (recorder.state === 'recording' || recorder.state === 'paused') {
      stopRecorder();
      await stoppedPromise.catch(() => undefined);
    }
    window.clearInterval(progressTimer);
    stopTracks();
    await markInterrupted();
    const cancelled = cancelRequested || options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError');
    await persistTerminalAttempt(cancelled ? 'cancelled' : 'failed', error);
    options.signal?.removeEventListener('abort', cancel);
    engine.stop();
    throw error instanceof Error ? error : new Error('Timeline export could not start');
  }

  // Let the final frame and audio tail reach MediaRecorder before stopping.
  engine.renderFrame();
  videoTrack?.requestFrame();
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  if (recorder.state === 'recording' || recorder.state === 'paused') {
    try {
      recorder.requestData();
    } catch {
      // No buffered data.
    }
    try {
      stopRecorder();
    } catch (error) {
      window.clearInterval(progressTimer);
      engine.pause();
      stopTracks();
      await markInterrupted();
      const failure = error instanceof Error ? error : new Error('MediaRecorder could not stop cleanly');
      await persistTerminalAttempt('failed', failure);
      options.signal?.removeEventListener('abort', cancel);
      engine.stop();
      throw failure;
    }
  }
  let blob: Blob;
  try {
    blob = await stoppedPromise;
  } catch (error) {
    window.clearInterval(progressTimer);
    engine.pause();
    stopTracks();
    await markInterrupted();
    const cancelled = cancelRequested || options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError');
    const failure = error instanceof Error ? error : new Error('MediaRecorder failed during creator export');
    await persistTerminalAttempt(cancelled ? 'cancelled' : 'failed', failure);
    options.signal?.removeEventListener('abort', cancel);
    engine.stop();
    throw failure;
  }
  window.clearInterval(progressTimer);
  onProgress?.({
    phase: 'finalizing',
    frame: Math.ceil(duration * fps),
    totalFrames: Math.ceil(duration * fps),
    elapsedSeconds: (Date.now() - startedAt) / 1000,
  });
  engine.pause();
  stopTracks();
  options.signal?.removeEventListener('abort', cancel);

  if (cancelRequested || options.signal?.aborted) {
    await markInterrupted();
    const error = new DOMException('Export cancelled by user', 'AbortError');
    await persistTerminalAttempt('cancelled', error);
    engine.stop();
    throw error;
  }
  if (!blob.size) {
    await markInterrupted();
    const error = new Error('The export produced no media data');
    await persistTerminalAttempt('failed', error);
    engine.stop();
    throw error;
  }
  await flushChunkWrites();

  let probed: ProbedMedia | null = null;
  try {
    probed = await probeMediaBlob(blob);
  } catch {
    // Keep the blob; the receipt records that probing failed.
  }
  const finishedAt = Date.now();
  const digest = await sha256Hex(blob);
  const measuredDuration = probed?.audioDurationSeconds ?? probed?.durationSeconds ?? duration;
  const driftSeconds = Math.abs(measuredDuration - duration);
  const warnings: string[] = [];
  if (!probed) warnings.push('The exported file could not be decoded for a media probe.');
  else if (!probed.hasAudio) warnings.push('No decodable audio samples were found in the exported file.');
  if (probed && driftSeconds > 1) warnings.push(`Real-time capture differed from the timeline by ${driftSeconds.toFixed(2)}s.`);

  const base = fileBase(project.name, 'creator');
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  const fileName = `${base}-${stamp}.webm`;
  const receiptFileName = creatorReceiptFileName(fileName);
  const receipt = buildExportReceipt({
    projectId: project.name,
    projectName: project.name,
    startedAt,
    finishedAt,
    durationSeconds: measuredDuration,
    expectedDurationSeconds: duration,
    driftSeconds: Number(driftSeconds.toFixed(3)),
    mimeType,
    blob,
    sha256: digest,
    width: probed?.width ?? canvas.width,
    height: probed?.height ?? canvas.height,
    fps: project.settings.fps,
    clipCount: normalized.length,
    captionCueCount: captions.length,
    captionLanguages: creator?.captionLanguages ?? [],
    activeCaptionLanguage: activeLanguage,
    audioTrackCount: probed?.hasAudio ? Math.max(1, audioTracks.length) : 0,
    videoTrackCount: probed?.width ? 1 : 0,
    warnings,
  });
  // Completion provenance and chunk removal are one step; failures keep chunks for recovery.
  await markStoredSession(sessionId, { status: 'complete', durationSec: measuredDuration, name: fileName, mime: mimeType }, true).catch(
    () => undefined,
  );
  await clearExportAttemptsExcept(sessionId).catch(() => undefined);
  await clearExportAttempt(sessionId).catch(() => undefined);
  engine.stop();
  downloadBlob(blob, fileName);
  downloadText(JSON.stringify(receipt, null, 2), receiptFileName);
  return { blob, receipt, fileName, receiptFileName, sessionId };
}

/** Rebuilds a downloadable WebM and an explicitly interrupted-provenance receipt from stored chunks. */
export async function recoverCreatorExport(sessionId: string): Promise<CreatorRecoveryResult | undefined> {
  const session = (await listRecoverableStoredSessions()).find((item) => item.id === sessionId);
  if (!session) return undefined;
  const blob = await readStoredRecordingBlob(session);
  if (!blob) throw new Error('No recoverable media chunks were found for this recording');
  let probed: ProbedMedia;
  try {
    probed = await probeMediaBlob(blob);
  } catch {
    throw new Error('The interrupted session cannot yet be decoded as playable media. Its chunks are kept for recovery.');
  }
  const startedAt = session.startedAt;
  const finishedAt = Date.now();
  const digest = await sha256Hex(blob);
  const elapsed = Math.max(0.001, (session.updatedAt - session.startedAt) / 1000);
  const durationSeconds = probed.audioDurationSeconds ?? probed.durationSeconds ?? elapsed;
  const meta = session.creator;
  const expected = meta?.expectedDurationSeconds;
  const drift = expected !== undefined && Number.isFinite(expected) ? Math.abs(durationSeconds - expected) : undefined;
  const receipt = buildExportReceipt({
    projectId: session.projectName,
    projectName: session.projectName,
    startedAt,
    finishedAt,
    durationSeconds,
    expectedDurationSeconds: expected,
    driftSeconds: drift !== undefined ? Number(drift.toFixed(3)) : undefined,
    mimeType: session.mime,
    blob,
    sha256: digest,
    width: probed.width ?? 1280,
    height: probed.height ?? 720,
    fps: meta?.fps ?? 30,
    clipCount: meta?.clipCount ?? 0,
    captionCueCount: meta?.captionCueCount ?? 0,
    captionLanguages: meta?.captionLanguages ?? [],
    activeCaptionLanguage: meta?.activeCaptionLanguage ?? '',
    audioTrackCount: probed.hasAudio ? 1 : 0,
    videoTrackCount: probed.width ? 1 : 0,
    provenance: 'recovered-interrupted',
    warnings: [
      'Recovered from an interrupted recording. The source session did not finish normally.',
      ...(drift !== undefined && drift > 1 ? [`Recovered capture differed from the timeline by ${drift.toFixed(2)}s.`] : []),
      ...(probed.hasAudio ? [] : ['No decodable audio samples were found in the recovered file.']),
    ],
  });
  await markStoredSession(sessionId, { status: 'recovered', durationSec: durationSeconds }, false).catch(() => undefined);
  await clearExportAttempt(sessionId).catch(() => undefined);
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  const base = fileBase(session.projectName, 'creator');
  const fileName = `${base}-${stamp}-RECOVERED.webm`;
  const receiptFileName = creatorReceiptFileName(fileName);
  downloadBlob(blob, fileName);
  downloadText(JSON.stringify(receipt, null, 2), receiptFileName);
  return { blob, receipt, fileName, receiptFileName, sessionId };
}

/** Drops a failed export attempt and its stored chunks. */
export async function discardCreatorRecovery(sessionId: string): Promise<void> {
  await clearExportAttempt(sessionId).catch(() => undefined);
  await discardStoredSession(sessionId).catch(() => undefined);
}
