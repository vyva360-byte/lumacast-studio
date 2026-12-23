import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/state/seed';
import { parseProject, projectWithoutLiveInputs, serializeProject } from '../src/lib/project';
import { onAirIds } from '../src/lib/utils';

function projectWith(inputs: Parameters<typeof Object>[0], patch: Partial<ReturnType<typeof createSeedProject>> = {}) {
  return { ...createSeedProject(), ...patch };
}

describe('project persistence', () => {
  it('round trips inputs, scenes, overlays, and settings', () => {
    const project = createSeedProject();
    const parsed = parseProject(serializeProject(project));
    expect(parsed.name).toBe('Evening Show');
    expect(parsed.inputs.map((input) => input.id)).toEqual(project.inputs.map((input) => input.id));
    expect(parsed.scenes).toHaveLength(2);
    expect(parsed.programId).toBe('demo-wide');
    expect(parsed.settings.fps).toBe(30);
  });

  it('normalizes malformed settings and drops missing overlay sources', () => {
    const raw = JSON.stringify({
      format: 'lumacast',
      version: 1,
      project: {
        id: 'p', name: 'Test', inputs: [], scenes: [],
        overlays: [{ id: 'o1', inputId: 'missing', active: true }],
        programId: 'missing', previewId: 'missing',
        settings: { width: 100, height: 9999, fps: 7, transitionMs: 50, masterVolume: 2 },
      },
    });
    const project = parseProject(raw);
    expect(project.settings.width).toBe(640);
    expect(project.settings.height).toBe(2160);
    expect(project.settings.fps).toBe(30);
    expect(project.settings.transitionMs).toBe(100);
    expect(project.settings.masterVolume).toBe(1);
    expect(project.overlays[0].inputId).toBeNull();
    expect(project.overlays[0].active).toBe(false);
  });

  it('drops live-only sources and repairs references on save', () => {
    const project = createSeedProject();
    project.inputs.push(
      { id: 'cam', name: 'Camera', type: 'camera', volume: 1, muted: false, solo: false, hasAudio: true, createdAt: 1 },
      { id: 'screen', name: 'Screen', type: 'screen', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
      { id: 'image-missing', name: 'Local Image', type: 'image', assetId: 'missing', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
    );
    project.scenes[0].layers.push(
      { id: 'l1', inputId: 'cam', preset: 'full', x: 0, y: 0, width: 1, height: 1, opacity: 1 },
      { id: 'l2', inputId: 'image-missing', preset: 'full', x: 0, y: 0, width: 1, height: 1, opacity: 1 },
    );
    project.overlays[0] = { id: 'overlay-1', inputId: 'screen', active: true };
    project.programId = 'cam';
    const saved = projectWithoutLiveInputs(project);
    expect(saved.inputs.some((input) => input.type === 'camera')).toBe(false);
    expect(saved.inputs.some((input) => input.type === 'screen')).toBe(false);
    expect(saved.scenes[0].layers.some((layer) => layer.inputId === 'cam')).toBe(false);
    expect(saved.scenes[0].layers.some((layer) => layer.inputId === 'image-missing')).toBe(true);
    expect(saved.overlays[0].inputId).toBeNull();
    expect(saved.programId).not.toBe('cam');
  });

  it('resolves scene layers and overlays on air recursively', () => {
    const project = createSeedProject();
    project.programId = 'scene-talk';
    project.overlays[0] = { id: 'overlay-1', inputId: 'title-score', active: true };
    const ids = onAirIds(project, true);
    expect(ids.has('demo-wide')).toBe(true);
    expect(ids.has('title-lower')).toBe(true);
    expect(ids.has('title-score')).toBe(true);
    expect(ids.has('demo-skyline')).toBe(false);
  });

  it('includes audio children of scenes when Follow Program is used', () => {
    const project = createSeedProject();
    project.inputs.find((input) => input.id === 'demo-guest')!.hasAudio = true;
    const scene = project.scenes.find((item) => item.id === 'scene-split')!;
    project.programId = scene.id;
    const ids = onAirIds(project, true);
    expect(ids.has('demo-guest')).toBe(true);
    expect(ids.has('demo-skyline')).toBe(true);
  });
});

describe('project validation', () => {
  it('rejects unsupported formats', () => {
    expect(() => parseProject('{}')).toThrow(/Unsupported/);
    expect(() => parseProject('not json')).toThrow(/not a valid/i);
  });

  it('keeps overlay slots bounded to four', () => {
    const project = createSeedProject();
    const raw = JSON.parse(serializeProject(project));
    raw.project.overlays = Array.from({ length: 8 }, (_, index) => ({ id: `o${index}`, inputId: null, active: false }));
    const parsed = parseProject(JSON.stringify(raw));
    expect(parsed.overlays).toHaveLength(4);
  });
});
