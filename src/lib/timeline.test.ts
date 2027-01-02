import { describe, expect, it } from 'vitest';
import {
  activeClipAt,
  clipFrameCount,
  clipsAt,
  makeTimelineClip,
  normalizeTimeline,
  secondsToTimecode,
  snapToFrame,
  sourceTimeForClip,
  timelineDuration,
} from './timeline';
import type { TimelineClip } from '../types';

function clip(id: string, start: number, duration: number, offset = 0, gain = 1): TimelineClip {
  return { id, inputId: id, start, duration, offset, gain };
}

describe('creator timeline normalization', () => {
  it('sorts clips by start and keeps them non-overlapping', () => {
    const normalized = normalizeTimeline([clip('b', 8, 3), clip('a', 0, 3), clip('c', 3, 2)]);
    expect(normalized.map((item) => [item.id, item.start, item.duration])).toEqual([
      ['a', 0, 3],
      ['c', 3, 2],
      ['b', 8, 3],
    ]);
    expect(timelineDuration(normalized)).toBe(11);
  });

  it('pushes overlapping clips after the previous clip end', () => {
    const normalized = normalizeTimeline([clip('a', 0, 4), clip('b', 2, 2)]);
    expect(normalized.map((item) => item.start)).toEqual([0, 4]);
    expect(timelineDuration(normalized)).toBe(6);
  });

  it('clamps negative values, tiny durations and out-of-range gain', () => {
    const normalized = normalizeTimeline([
      { id: 'a', inputId: 'a', start: -5, duration: 0, offset: -3, gain: 4 },
      { id: 'b', inputId: 'b', start: 1, duration: 2, offset: 0, gain: -2 },
      { id: 'c', inputId: 'c', start: 4, duration: 1, offset: 0, gain: Number.NaN },
    ]);
    expect(normalized[0]).toMatchObject({ start: 0, duration: 0.1, offset: 0, gain: 1 });
    expect(normalized[1].gain).toBe(0);
    expect(normalized[2].gain).toBe(1);
  });

  it('resolves the active clip and trims source time', () => {
    const clips = [clip('a', 0, 4, 1.5), clip('b', 4, 2)];
    expect(activeClipAt(clips, 3.9)?.id).toBe('a');
    expect(activeClipAt(clips, 4)?.id).toBe('b');
    expect(activeClipAt(clips, 10)).toBeUndefined();
    expect(sourceTimeForClip(clips[0], 2.5)).toBe(4);
    expect(clipsAt(clips, 4).map((item) => item.id)).toEqual(['b']);
  });

  it('snaps and counts frames reproducibly', () => {
    expect(snapToFrame(1.234, 30)).toBeCloseTo(1.233333, 5);
    expect(snapToFrame(1.2, 0)).toBe(1.2);
    expect(clipFrameCount(clip('a', 0, 2.5), 30)).toBe(75);
    expect(clipFrameCount(clip('a', 0, 0.01), 30)).toBe(1);
    expect(secondsToTimecode(3.5, 30)).toBe('00:00:03:15');
    expect(secondsToTimecode(3661, 25)).toBe('01:01:01:00');
  });

  it('creates a normalized clip with a unique id', () => {
    const made = makeTimelineClip('demo-wide', -1, 0.01, -2, 3);
    expect(made.id).toMatch(/^clip-/);
    expect(made).toMatchObject({ inputId: 'demo-wide', start: 0, duration: 0.1, offset: 0, gain: 1 });
    const second = makeTimelineClip('demo-wide', 0, 1);
    expect(second.id).not.toBe(made.id);
  });
});
