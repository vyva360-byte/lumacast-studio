import { safeFileName } from './utils';

export type RecordingEndReason = 'stop' | 'error' | 'track-ended';

export interface RecordingGuardState {
  /** Start time shifted forward by each pause so the timer and duration omit paused time. */
  startedAt: number;
  pausedAt: number | null;
  chunks: Blob[];
  finalized: boolean;
  endReason: RecordingEndReason | null;
  interrupted: boolean;
}

export type RecordingFinalizeOutcome =
  | { status: 'saved'; blob: Blob; mime: string; durationSec: number; interrupted: boolean; reason: RecordingEndReason }
  | { status: 'empty'; interrupted: boolean; reason: RecordingEndReason }
  | { status: 'duplicate' };

export interface RecoverableSessionLike {
  status: string;
  chunkCount: number;
}

export function createRecordingGuard(startedAt: number): RecordingGuardState {
  return { startedAt, pausedAt: null, chunks: [], finalized: false, endReason: null, interrupted: false };
}

/** Adds one encoder chunk. Empty chunks and chunks that arrive after finalize are ignored. */
export function addRecordingChunk(state: RecordingGuardState, chunk: Blob | null | undefined): boolean {
  if (state.finalized || !chunk || chunk.size <= 0) return false;
  state.chunks.push(chunk);
  return true;
}

/** Marks the recording paused and returns the pause start time. */
export function pauseRecordingGuard(state: RecordingGuardState, now: number): number | null {
  if (state.finalized || state.pausedAt !== null) return null;
  state.pausedAt = now;
  return now;
}

/** Resumes a paused recording and returns the idle time in milliseconds. */
export function resumeRecordingGuard(state: RecordingGuardState, now: number): number {
  if (state.pausedAt === null) return 0;
  const pausedMs = Math.max(0, now - state.pausedAt);
  state.startedAt += pausedMs;
  state.pausedAt = null;
  return pausedMs;
}

/** Active recording duration in milliseconds, omitting paused time. */
export function activeRecordingMs(state: RecordingGuardState, now: number): number {
  const end = state.pausedAt ?? now;
  return Math.max(0, end - state.startedAt);
}

/**
 * Finishes a recording session exactly once. A manual stop, a recorder error and a source track
 * end all keep the chunks collected so far, so a partial recording can still be downloaded or
 * reused. Duplicate stop/error callbacks return `duplicate` and never erase the first result.
 */
export function finalizeRecordingGuard(
  state: RecordingGuardState,
  reason: RecordingEndReason,
  now: number,
  mime: string,
): RecordingFinalizeOutcome {
  if (state.finalized) return { status: 'duplicate' };
  state.finalized = true;
  state.endReason = reason;
  state.interrupted = reason !== 'stop';
  const interrupted = state.interrupted;
  if (state.chunks.length === 0) return { status: 'empty', interrupted, reason };
  const durationSec = Math.max(0.1, activeRecordingMs(state, now) / 1000);
  const type = mime.split(';')[0] || 'video/webm';
  const blob = new Blob(state.chunks, { type });
  return { status: 'saved', blob, mime: type, durationSec, interrupted, reason };
}

/** Builds a unique recording file name. The suffix keeps two recordings in one second apart. */
export function recordingFileName(projectName: string, mime: string, now: number, suffix: string): string {
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const extension = mime.includes('mp4') ? 'mp4' : 'webm';
  const unique = suffix.replace(/[^a-z0-9]/gi, '').slice(-6).toLowerCase() || 'rec';
  return `${safeFileName(projectName)}-${stamp}-${unique}.${extension}`;
}

/** Adds an interruption marker before the file extension. */
export function interruptedFileName(name: string): string {
  if (/-interrupted(\.[a-z0-9]+)$/i.test(name)) return name;
  return name.replace(/(\.[a-z0-9]+)$/i, '-interrupted$1');
}

/**
 * A session can be rebuilt again on every launch until it is complete or the user deletes it.
 * Recovered sessions keep their chunks on purpose so a second reload cannot lose the partial file.
 */
export function isRecoverableRecording(session: RecoverableSessionLike): boolean {
  return session.status !== 'complete' && session.chunkCount > 0;
}

export interface TrackEndedBinding {
  detach(): void;
}

export interface TrackLike {
  addEventListener(type: 'ended', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'ended', listener: () => void): void;
}

/**
 * Binds a source track's real `ended` event (device removal or stopped capture).
 * Calling track.stop() does not fire `ended`; a real source loss does.
 */
export function bindTrackEnded(track: TrackLike, onEnded: () => void): TrackEndedBinding {
  let fired = false;
  const handleEnded = () => {
    if (fired) return;
    fired = true;
    onEnded();
  };
  track.addEventListener('ended', handleEnded, { once: true });
  return {
    detach: () => {
      fired = true;
      track.removeEventListener('ended', handleEnded);
    },
  };
}

export interface RecorderLike {
  state: 'inactive' | 'recording' | 'paused';
  requestData(): void;
  stop(): void;
  resume(): void;
  addEventListener(type: 'stop', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'stop', listener: () => void): void;
}

/**
 * MediaRecorder emits the final `dataavailable` after stop(). Wait for that flush before the
 * session is finalized, otherwise the last recoverable chunk can be lost. A paused recorder is
 * resumed first so the flush can complete. The timeout stops a recorder that never stops itself.
 */
export function flushRecorder(recorder: RecorderLike, timeoutMs = 300): Promise<void> {
  if (recorder.state === 'inactive') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      recorder.removeEventListener('stop', finish);
      resolve();
    };
    const stopNow = () => {
      if (settled) return;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        finish();
      }
    };
    recorder.addEventListener('stop', finish, { once: true });
    try {
      if (recorder.state === 'paused') recorder.resume();
      if (recorder.state === 'recording') recorder.requestData();
      timer = setTimeout(() => {
        if (settled) return;
        stopNow();
        // Never wait forever for a stop event that a broken recorder does not send.
        if (settled) return;
        timer = setTimeout(finish, Math.max(50, Math.min(200, timeoutMs)));
      }, Math.max(0, timeoutMs));
    } catch {
      finish();
    }
  });
}
