import type { CaptionCue, TimelineClip } from '../types';

/** Normalize a timeline so clips are non-overlapping, ordered and valid. */
export function normalizeTimeline(clips: TimelineClip[]): TimelineClip[] {
  const sorted = [...clips]
    .map((clip) => ({
      ...clip,
      start: Math.max(0, Number(clip.start) || 0),
      duration: Math.max(0.1, Number(clip.duration) || 0.1),
      offset: Math.max(0, Number(clip.offset) || 0),
      gain: Number.isFinite(clip.gain) ? Math.min(1, Math.max(0, Number(clip.gain))) : 1,
    }))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const result: TimelineClip[] = [];
  let cursor = 0;
  for (const clip of sorted) {
    const start = Math.max(cursor, clip.start);
    result.push({ ...clip, start });
    cursor = start + clip.duration;
  }
  return result;
}

export function timelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
}

export function clipsAt(clips: TimelineClip[], time: number): TimelineClip[] {
  return clips.filter((clip) => time >= clip.start && time < clip.start + clip.duration);
}

export function activeClipAt(clips: TimelineClip[], time: number): TimelineClip | undefined {
  return clipsAt(clips, time).sort((a, b) => b.start - a.start)[0];
}

export function sourceTimeForClip(clip: TimelineClip, timelineTime: number): number {
  const within = Math.max(0, Math.min(clip.duration, timelineTime - clip.start));
  return clip.offset + within;
}

export function snapToFrame(seconds: number, fps: number): number {
  if (!(fps > 0)) return seconds;
  return Math.round(seconds * fps) / fps;
}

export function clipFrameCount(clip: TimelineClip, fps: number): number {
  return Math.max(1, Math.round(clip.duration * fps));
}

export function captionTimelineDuration(captions: CaptionCue[]): number {
  return captions.reduce((max, cue) => Math.max(max, cue.end), 0);
}

export function secondsToTimecode(seconds: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps));
  const totalFrames = Math.max(0, Math.round(seconds * safeFps));
  const frames = totalFrames % safeFps;
  const wholeSeconds = Math.floor(totalFrames / safeFps);
  const secs = wholeSeconds % 60;
  const mins = Math.floor(wholeSeconds / 60) % 60;
  const hours = Math.floor(wholeSeconds / 3600);
  return [hours, mins, secs].map((part) => String(part).padStart(2, '0')).join(':') + `:${String(frames).padStart(2, '0')}`;
}

export function makeTimelineClip(inputId: string, start: number, duration: number, offset = 0, gain = 1): TimelineClip {
  return {
    id: `clip-${Math.random().toString(36).slice(2, 10)}`,
    inputId,
    start: Math.max(0, start),
    duration: Math.max(0.1, duration),
    offset: Math.max(0, offset),
    gain: Math.min(1, Math.max(0, gain)),
  };
}