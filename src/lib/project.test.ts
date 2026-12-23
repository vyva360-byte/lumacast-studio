import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../state/seed';
import type { InputDef, Project } from '../types';
import { parseProjectFile, serializeProject } from './project';
import { collectOnAirIds } from './utils';

function projectWith(inputs: InputDef[], patch: Partial<Project> = {}): Project {
  return { ...createSeedProject(), inputs, ...patch };
}

describe('project file round trip', () => {
  it('keeps every seeded input through serialize and parse', () => {
    const seed = createSeedProject();
    const saved = serializeProject(seed);
    const reopened = parseProjectFile(JSON.stringify(saved));

    expect(reopened.name).toBe('Evening Edition');
    expect(reopened.inputs.map((i) => i.id)).toEqual(seed.inputs.map((i) => i.id));
    expect(reopened.programId).toBe('demo-wide');
    expect(reopened.previewId).toBe('demo-skyline');
    expect(reopened.overlays[0]).toBe('title-lower');
    expect(reopened.overlayActive[0]).toBe(true);
    expect(reopened.inputs.find((i) => i.id === 'title-lower')?.title?.heading).toBe('Maya Chen');
  });

  it('drops live-only sources and asset-less media but keeps asset-backed files', () => {
    const live: InputDef[] = [
      { id: 'cam', type: 'camera', name: 'Camera', hasAudio: true, volume: 1, muted: false },
      { id: 'scr', type: 'screen', name: 'Screen', hasAudio: false, volume: 1, muted: false },
      { id: 'rep', type: 'replay', name: 'Replay 01', hasAudio: false, volume: 1, muted: false },
      { id: 'img-missing', type: 'image', name: 'Local image', hasAudio: false, volume: 1, muted: false },
      { id: 'img-saved', type: 'image', name: 'Saved image', assetId: 'asset-1', hasAudio: false, volume: 1, muted: false },
      { id: 'color', type: 'color', name: 'Colour', color: '#112233', hasAudio: false, volume: 1, muted: false },
    ];
    const saved = serializeProject(projectWith(live, { programId: 'rep', previewId: 'cam', overlays: ['rep', null, null, null], overlayActive: [true, false, false, false] }));

    expect(saved.inputs.map((i) => i.id)).toEqual(['img-saved', 'color']);
    expect(saved.inputs.find((i) => i.id === 'img-saved')?.assetId).toBe('asset-1');
    expect(saved.programId).toBe('img-saved');
    // Preview falls back to a different visual source so the next Take stays possible.
    expect(saved.previewId).toBe('color');
    expect(saved.overlays).toEqual([null, null, null, null]);
    expect(saved.overlayActive).toEqual([false, false, false, false]);
  });
});

describe('parseProjectFile validation', () => {
  it('rejects invalid JSON and projects with no usable inputs', () => {
    expect(() => parseProjectFile('not json')).toThrow('This file is not valid JSON.');
    expect(() => parseProjectFile(JSON.stringify({ inputs: [] }))).toThrow('This project does not contain any usable inputs.');
    expect(() => parseProjectFile(JSON.stringify({ inputs: [{ type: 'unknown' }] }))).toThrow('does not contain any usable inputs');
  });

  it('repairs broken references and fills missing settings', () => {
    const project = parseProjectFile(
      JSON.stringify({
        name: 'Broken refs',
        inputs: [
          { id: 'a', type: 'demo', name: 'Feed A', demoKind: 'wide' },
          { id: 'b', type: 'scene', name: 'Scene', sceneLayers: [{ inputId: 'missing', preset: 'nope', opacity: 3 }, { inputId: 'a', preset: 'half-left' }] },
        ],
        programId: 'ghost',
        previewId: 'a',
        overlays: ['ghost', 'b'],
        overlayActive: [true, true],
        transitionType: 'not-a-transition',
      }),
    );

    expect(project.settings.width).toBe(1280);
    expect(project.settings.height).toBe(720);
    expect(project.settings.fps).toBe(30);
    expect(project.transitionType).toBe('fade');
    expect(project.programId).toBe('a');
    expect(project.inputs[1].sceneLayers).toEqual([{ inputId: 'a', preset: 'half-left', opacity: 1 }]);
    expect(project.overlays).toEqual([null, 'b', null, null]);
    expect(project.overlayActive).toEqual([false, true, false, false]);
  });
});

describe('collectOnAirIds', () => {
  it('follows scene layers and only active overlays', () => {
    const seed = createSeedProject();
    const sceneProgram = { ...seed, programId: 'scene-pip', overlays: ['title-lower', 'title-ticker', null, null], overlayActive: [true, false, false, false] };
    const onAir = collectOnAirIds(sceneProgram);

    expect(onAir.has('scene-pip')).toBe(true);
    expect(onAir.has('demo-wide')).toBe(true);
    expect(onAir.has('demo-guest')).toBe(true);
    expect(onAir.has('demo-skyline')).toBe(false);
    expect(onAir.has('title-lower')).toBe(true);
    expect(onAir.has('title-ticker')).toBe(false);
  });
});
