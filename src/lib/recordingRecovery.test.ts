import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activeRecordingMs,
  addRecordingChunk,
  bindTrackEnded,
  createRecordingGuard,
  finalizeRecordingGuard,
  flushRecorder,
  interruptedFileName,
  isRecoverableRecording,
  pauseRecordingGuard,
  recordingFileName,
  resumeRecordingGuard,
  type RecorderLike,
} from './recordingRecovery';

class FakeRecorder implements RecorderLike {
  state: 'inactive' | 'recording' | 'paused' = 'recording';
  calls: string[] = [];
  listeners = new Set<() => void>();
  autoStop = true;
  stopDelay = 0;
  throwOnRequest = false;

  requestData(): void {
    this.calls.push('requestData');
    if (this.throwOnRequest) throw new Error('encoder gone');
  }

  resume(): void {
    this.calls.push('resume');
    this.state = 'recording';
  }

  stop(): void {
    this.calls.push('stop');
    if (!this.autoStop) return;
    this.state = 'inactive';
    setTimeout(() => {
      for (const listener of [...this.listeners]) listener();
    }, this.stopDelay);
  }

  addEventListener(_type: 'stop', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'stop', listener: () => void): void {
    this.listeners.delete(listener);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('recording guard', () => {
  it('collects non-empty chunks and ignores empty or late chunks', () => {
    const guard = createRecordingGuard(1000);
    expect(addRecordingChunk(guard, null)).toBe(false);
    expect(addRecordingChunk(guard, new Blob([]))).toBe(false);
    expect(addRecordingChunk(guard, new Blob(['abc'], { type: 'video/webm' }))).toBe(true);
    expect(guard.chunks).toHaveLength(1);
    finalizeRecordingGuard(guard, 'stop', 2000, 'video/webm');
    expect(addRecordingChunk(guard, new Blob(['late'], { type: 'video/webm' }))).toBe(false);
    expect(guard.chunks).toHaveLength(1);
  });

  it('omits paused time from the timer and the saved duration', () => {
    const guard = createRecordingGuard(1000);
    expect(pauseRecordingGuard(guard, 2000)).toBe(2000);
    expect(pauseRecordingGuard(guard, 2500)).toBeNull();
    expect(activeRecordingMs(guard, 5000)).toBe(1000);
    expect(resumeRecordingGuard(guard, 5000)).toBe(3000);
    expect(guard.startedAt).toBe(4000);
    expect(activeRecordingMs(guard, 5500)).toBe(1500);
    addRecordingChunk(guard, new Blob(['audio'], { type: 'video/webm' }));
    const outcome = finalizeRecordingGuard(guard, 'stop', 5500, 'video/webm;codecs=vp8,opus');
    expect(outcome.status).toBe('saved');
    if (outcome.status !== 'saved') return;
    expect(outcome.durationSec).toBe(1.5);
    expect(outcome.interrupted).toBe(false);
    expect(outcome.blob.type).toBe('video/webm');
    expect(outcome.blob.size).toBe(5);
  });

  it('keeps the recoverable partial bytes for an error or a track end', () => {
    for (const reason of ['error', 'track-ended'] as const) {
      const guard = createRecordingGuard(0);
      addRecordingChunk(guard, new Blob(['partial'], { type: 'video/webm' }));
      const outcome = finalizeRecordingGuard(guard, reason, 4000, 'video/webm');
      expect(outcome.status).toBe('saved');
      if (outcome.status !== 'saved') continue;
      expect(outcome.interrupted).toBe(true);
      expect(outcome.blob.size).toBe(7);
      expect(outcome.reason).toBe(reason);
      expect(outcome.durationSec).toBe(4);
    }
  });

  it('finalizes exactly once so a duplicate stop never erases the saved file', () => {
    const guard = createRecordingGuard(0);
    addRecordingChunk(guard, new Blob(['first'], { type: 'video/webm' }));
    const first = finalizeRecordingGuard(guard, 'stop', 1000, 'video/webm');
    const second = finalizeRecordingGuard(guard, 'error', 2000, 'video/webm');
    expect(first.status).toBe('saved');
    expect(second).toEqual({ status: 'duplicate' });
    expect(guard.chunks).toHaveLength(1);
    expect(guard.interrupted).toBe(false);
  });

  it('reports an interrupted session that stopped before any data arrived', () => {
    const guard = createRecordingGuard(0);
    const outcome = finalizeRecordingGuard(guard, 'track-ended', 1000, 'video/webm');
    expect(outcome).toEqual({ status: 'empty', interrupted: true, reason: 'track-ended' });
  });

  it('applies the pause end time when a paused recording is finalized', () => {
    const guard = createRecordingGuard(0);
    pauseRecordingGuard(guard, 2000);
    addRecordingChunk(guard, new Blob(['x'], { type: 'video/webm' }));
    const outcome = finalizeRecordingGuard(guard, 'stop', 9000, 'video/webm');
    expect(outcome.status).toBe('saved');
    if (outcome.status === 'saved') expect(outcome.durationSec).toBe(2);
  });
});

describe('recording file names', () => {
  it('keeps two recordings in the same second apart and sanitizes the project name', () => {
    const at = Date.UTC(2027, 0, 1, 12, 0, 0, 500);
    const a = recordingFileName('My Show! / Live', 'video/webm;codecs=vp8', at, 'ABCDEF12');
    const b = recordingFileName('My Show! / Live', 'video/webm;codecs=vp8', at, 'ZZZZZZ99');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^my-show-live-2027-01-01T12-00-00-(?:cdef12|zzzz99)\.webm$/);
    expect(b).toMatch(/^my-show-live-2027-01-01T12-00-00-zzzz99\.webm$/);
    expect(recordingFileName('show', 'video/mp4;codecs=avc1', at, 'rec-77aa11')).toMatch(/\.mp4$/);
    expect(recordingFileName('   ', 'video/webm', at, '')).toMatch(/^lumacast-project-.*-rec\.webm$/);
  });

  it('adds the interruption marker once before the extension', () => {
    expect(interruptedFileName('show-2027.webm')).toBe('show-2027-interrupted.webm');
    expect(interruptedFileName('show-2027-interrupted.webm')).toBe('show-2027-interrupted.webm');
  });
});

describe('recoverable session filter', () => {
  it('offers every non-complete session with chunks, including one already recovered', () => {
    expect(isRecoverableRecording({ status: 'recording', chunkCount: 2 })).toBe(true);
    expect(isRecoverableRecording({ status: 'interrupted', chunkCount: 1 })).toBe(true);
    expect(isRecoverableRecording({ status: 'recovered', chunkCount: 3 })).toBe(true);
    expect(isRecoverableRecording({ status: 'recording', chunkCount: 0 })).toBe(false);
    expect(isRecoverableRecording({ status: 'recovered', chunkCount: 0 })).toBe(false);
    expect(isRecoverableRecording({ status: 'complete', chunkCount: 3 })).toBe(false);
  });
});

class FakeTrack {
  records: { listener: () => void; once: boolean }[] = [];

  addEventListener(_type: 'ended', listener: () => void, options?: { once?: boolean }): void {
    this.records.push({ listener, once: Boolean(options?.once) });
  }

  removeEventListener(_type: 'ended', listener: () => void): void {
    this.records = this.records.filter((record) => record.listener !== listener);
  }

  fireEnded(): void {
    for (const record of [...this.records]) {
      if (record.once) this.removeEventListener('ended', record.listener);
      record.listener();
    }
  }
}

describe('source track ended binding', () => {
  it('reports a real track end once and stops reporting after detach', () => {
    const track = new FakeTrack();
    let ended = 0;
    const binding = bindTrackEnded(track, () => {
      ended += 1;
    });
    track.fireEnded();
    track.fireEnded();
    expect(ended).toBe(1);
    expect(track.records).toHaveLength(0);

    const second = bindTrackEnded(track, () => {
      ended += 1;
    });
    expect(track.records).toHaveLength(1);
    second.detach();
    expect(track.records).toHaveLength(0);
    track.fireEnded();
    expect(ended).toBe(1);
    binding.detach();
  });
});

describe('recorder flush', () => {
  it('resolves at once for an inactive recorder', async () => {
    const recorder = new FakeRecorder();
    recorder.state = 'inactive';
    await flushRecorder(recorder, 50);
    expect(recorder.calls).toEqual([]);
  });

  it('requests buffered data and waits for the final stop event', async () => {
    vi.useFakeTimers();
    const recorder = new FakeRecorder();
    recorder.stopDelay = 40;
    let settled = false;
    const flush = flushRecorder(recorder, 300).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(recorder.calls).toEqual(['requestData']);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(recorder.calls).toEqual(['requestData', 'stop']);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(40);
    await vi.advanceTimersByTimeAsync(1);
    await flush;
    expect(settled).toBe(true);
  });

  it('resumes a paused recorder before flushing', async () => {
    vi.useFakeTimers();
    const recorder = new FakeRecorder();
    recorder.state = 'paused';
    const flush = flushRecorder(recorder, 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(recorder.calls).toEqual(['resume', 'requestData']);
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(1);
    await flush;
    expect(recorder.calls).toContain('stop');
  });

  it('still resolves when the recorder never sends a stop event', async () => {
    vi.useFakeTimers();
    const recorder = new FakeRecorder();
    recorder.autoStop = false;
    let settled = false;
    const flush = flushRecorder(recorder, 100).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(recorder.calls).toContain('stop');
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(1);
    await flush;
    expect(settled).toBe(true);
  });

  it('resolves when requestData throws', async () => {
    const recorder = new FakeRecorder();
    recorder.throwOnRequest = true;
    await flushRecorder(recorder, 100);
    expect(recorder.calls).toEqual(['requestData']);
  });
});
