import { describe, expect, it } from 'vitest';
import { clamp, coverCrop, easeInOut, formatTimecode, onAirIds } from '../src/lib/utils';
import { createSeedProject } from '../src/state/seed';

describe('engine math', () => {
  it('clamps and eases values', () => {
    expect(clamp(1.4, 0, 1)).toBe(1);
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBe(0.5);
  });

  it('formats timecodes', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00');
    expect(formatTimecode(61.5, 30)).toBe('00:01:01:15');
  });

  it('covers source aspect ratios without distortion', () => {
    const wide = coverCrop(1920, 1080, 1280, 720);
    expect(wide.width).toBe(1280);
    expect(wide.height).toBe(720);
    const square = coverCrop(1000, 1000, 1280, 720);
    expect(square.width).toBe(1280);
    expect(square.height).toBe(1280);
    expect(square.y).toBeLessThan(0);
  });

  it('does not recurse forever through scene cycles', () => {
    const project = createSeedProject();
    project.scenes.push({ id: 'loop', name: 'Loop', createdAt: 1, layers: [{ id: 'l', inputId: 'loop', preset: 'full', x: 0, y: 0, width: 1, height: 1, opacity: 1 }] });
    project.inputs.push({ id: 'loop', name: 'Loop', type: 'scene', sceneId: 'loop', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 });
    project.programId = 'loop';
    const ids = onAirIds(project, true);
    expect(ids.has('loop')).toBe(true);
  });
});
