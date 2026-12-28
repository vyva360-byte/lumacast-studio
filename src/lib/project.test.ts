import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../state/seed';
import type { ChannelAudio, InputDef, Project } from '../types';
import { parseProjectFile, serializeProject } from './project';
import { collectOnAirIds } from './utils';

function projectWith(inputs: InputDef[], patch: Partial<Project> = {}): Project {
  return { ...createSeedProject(), inputs, ...patch };
}

const EARLIER_INPUT_TYPES = ['camera', 'screen', 'video', 'image', 'audio', 'color', 'title', 'scene', 'replay', 'demo'];
const EARLIER_LAYER_PRESETS = ['full', 'pip-br', 'pip-bl', 'pip-tr', 'pip-tl', 'split-left', 'split-right', 'lower-third', 'custom'];

describe('project file round trip', () => {
  it('keeps every seeded input through serialize and parse', () => {
    const seed = createSeedProject();
    const raw = serializeProject(seed);
    const file = JSON.parse(raw);
    expect(file.format).toBe('lumacast');
    expect(file.version).toBe(1);
    const reopened = parseProjectFile(raw);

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
      { id: 'mic', type: 'mic', name: 'Studio Mic', hasAudio: true, volume: 1, muted: false },
      { id: 'img-missing', type: 'image', name: 'Local image', hasAudio: false, volume: 1, muted: false },
      { id: 'img-saved', type: 'image', name: 'Saved image', assetId: 'asset-1', hasAudio: false, volume: 1, muted: false },
      { id: 'color', type: 'color', name: 'Colour', color: '#112233', hasAudio: false, volume: 1, muted: false },
    ];
    const raw = serializeProject(
      projectWith(live, { programId: 'rep', previewId: 'cam', overlays: ['rep', null, null, null], overlayActive: [true, false, false, false] }),
    );
    const file = JSON.parse(raw);
    expect(file.project.inputs.map((i: { id: string }) => i.id)).toEqual(['img-saved', 'color']);

    const saved = parseProjectFile(raw);
    expect(saved.inputs.map((i) => i.id)).toEqual(['img-saved', 'color']);
    expect(saved.inputs.find((i) => i.id === 'img-saved')?.assetId).toBe('asset-1');
    expect(saved.programId).toBe('img-saved');
    // Preview falls back to a different visual source so the next Take stays possible.
    expect(saved.previewId).toBe('color');
    expect(saved.overlays).toEqual([null, null, null, null]);
    expect(saved.overlayActive).toEqual([false, false, false, false]);
  });
});

describe('project file compatibility with the earlier main build', () => {
  it('exports every field the earlier build reads', () => {
    const seed = createSeedProject();
    const video: InputDef = {
      id: 'video-1',
      type: 'video',
      name: 'Clip',
      hasAudio: true,
      volume: 0.85,
      muted: false,
      assetId: 'asset-1',
      loop: false,
      playbackRate: 1.5,
    };
    const project = projectWith([...seed.inputs, video], {
      programId: 'video-1',
      previewId: 'scene-pip',
      overlays: ['title-lower', 'title-score', null, null],
      overlayActive: [true, true, false, false],
      transitionType: 'wipeV',
      settings: { ...seed.settings, width: 1920, height: 1080, fps: 50, transitionDurationMs: 900 },
    });

    const file = JSON.parse(serializeProject(project));
    expect(file.format).toBe('lumacast');
    expect(file.version).toBe(1);
    const p = file.project;
    expect(p.settings.transitionMs).toBe(900);
    expect(p.settings.width).toBe(1920);
    expect(p.settings.autoFollow).toBe(false);
    expect(p.transitionType).toBe('verticalWipe');
    expect(p.overlays).toEqual([
      { id: 'overlay-1', inputId: 'title-lower', active: true },
      { id: 'overlay-2', inputId: 'title-score', active: true },
      { id: 'overlay-3', inputId: null, active: false },
      { id: 'overlay-4', inputId: null, active: false },
    ]);
    expect(p.inputs.every((input: { type: string }) => EARLIER_INPUT_TYPES.includes(input.type))).toBe(true);

    const sceneInput = p.inputs.find((input: { id: string }) => input.id === 'scene-pip');
    expect(sceneInput).toMatchObject({ type: 'scene', sceneId: 'scene-pip' });
    const scene = p.scenes.find((item: { id: string }) => item.id === 'scene-pip');
    expect(scene.layers).toHaveLength(2);
    expect(scene.layers[0]).toMatchObject({ inputId: 'demo-wide', preset: 'full', x: 0, y: 0, width: 1, height: 1 });
    expect(scene.layers[1]).toMatchObject({ inputId: 'demo-guest', preset: 'pip-tr', opacity: 1 });
    for (const layer of p.scenes.flatMap((item: { layers: { preset: string }[] }) => item.layers)) {
      expect(EARLIER_LAYER_PRESETS).toContain(layer.preset);
    }

    const exportedVideo = p.inputs.find((input: { id: string }) => input.id === 'video-1');
    expect(exportedVideo).toMatchObject({ loop: false, playbackRate: 1.5, assetId: 'asset-1' });
    expect(exportedVideo.title).toBeUndefined();

    const lower = p.inputs.find((input: { id: string }) => input.id === 'title-lower').title;
    expect(lower).toMatchObject({ kind: 'lower', heading: 'Maya Chen', subheading: 'Evening Edition · 7 PM', accent: '#c8f560' });
    const ticker = p.inputs.find((input: { id: string }) => input.id === 'title-ticker').title;
    expect(ticker.heading).toContain('MARKETS CLOSE HIGHER');
    const score = p.inputs.find((input: { id: string }) => input.id === 'title-score').title;
    expect(score).toMatchObject({ kind: 'score', home: 'NORTH', away: 'SOUTH', homeScore: 2, awayScore: 1, heading: '2ND · 08:42', subheading: '' });
  });

  it('opens a project saved by the earlier main build', () => {
    const mainFile = {
      format: 'lumacast',
      version: 1,
      project: {
        id: 'project-legacy',
        name: 'Earlier Show',
        inputs: [
          { id: 'demo-virtual', name: 'Virtual Set', type: 'demo', demoKind: 'virtual', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
          { id: 'demo-skyline', name: 'City Skyline', type: 'demo', demoKind: 'skyline', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
          {
            id: 'title-lower', name: 'Lower Third', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'lower', style: 'glass', heading: 'Earlier Anchor', subheading: 'LIVE', home: 'HOME', away: 'AWAY', homeScore: 0, awayScore: 0, accent: '#c8f560' },
          },
          {
            id: 'title-score', name: 'Score', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'score', style: 'bold', heading: '', subheading: 'MATCH DAY', home: 'NORTH', away: 'SOUTH', homeScore: 3, awayScore: 2, accent: '#ffb340' },
          },
          {
            id: 'title-ticker', name: 'Ticker', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'ticker', style: 'bold', heading: 'Headline from main', subheading: 'BREAKING', home: 'HOME', away: 'AWAY', homeScore: 0, awayScore: 0, accent: '#ff5d6c' },
          },
          {
            id: 'title-ident', name: 'Ident', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'ident', style: 'glass', heading: 'MAIN SHOW', subheading: 'YOUR TAGLINE', home: 'HOME', away: 'AWAY', homeScore: 0, awayScore: 0, accent: '#c8f560' },
          },
          {
            id: 'title-score-heading', name: 'Score Label Only', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'score', style: 'bold', heading: 'DERBY DAY', subheading: '', home: 'EAGLES', away: 'HAWKS', homeScore: 1, awayScore: 0, accent: '#ffb340' },
          },
          { id: 'video-1', name: 'Clip', type: 'video', volume: 0.8, muted: false, solo: false, hasAudio: true, assetId: 'asset-main', loop: false, playbackRate: 1.5, createdAt: 1, mime: 'video/webm' },
          {
            id: 'camera-key', name: 'Key Cam', type: 'camera', volume: 0.85, muted: false, solo: false, hasAudio: true, createdAt: 1,
            chroma: { enabled: true, color: '#00b140', tolerance: 0.4, spill: 0.3, virtualBackground: 'sky' },
          },
          { id: 'color-slate', name: 'Slate', type: 'color', color: '#102030', volume: 0.8, muted: true, solo: false, hasAudio: false, createdAt: 1 },
          { id: 'scene-talk', name: 'Talk Show', type: 'scene', sceneId: 'scene-talk', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1 },
        ],
        scenes: [
          {
            id: 'scene-talk',
            name: 'Talk Show',
            createdAt: 1,
            layers: [
              { id: 'l1', inputId: 'demo-virtual', preset: 'pip-br', x: 0.66, y: 0.64, width: 0.31, height: 0.31, opacity: 1 },
              { id: 'l2', inputId: 'title-lower', preset: 'lower-third', x: 0.06, y: 0.68, width: 0.62, height: 0.22, opacity: 1 },
              { id: 'l3', inputId: 'color-slate', preset: 'custom', x: 0.1, y: 0.2, width: 0.3, height: 0.4, opacity: 0.5 },
            ],
          },
        ],
        overlays: [
          { id: 'overlay-1', inputId: 'title-lower', active: true },
          { id: 'overlay-2', inputId: 'missing', active: true },
          { id: 'overlay-3', inputId: null, active: false },
          { id: 'overlay-4', inputId: null, active: false },
        ],
        previewId: 'demo-skyline',
        programId: 'scene-talk',
        settings: { width: 1920, height: 1080, fps: 25, transitionMs: 900, masterVolume: 0.7, autoFollow: true },
      },
    };

    const project = parseProjectFile(JSON.stringify(mainFile));
    expect(project.name).toBe('Earlier Show');
    expect(project.settings).toMatchObject({ width: 1920, height: 1080, fps: 25, transitionDurationMs: 900, masterVolume: 0.7, autoFollow: true });
    expect(project.programId).toBe('scene-talk');
    expect(project.previewId).toBe('demo-skyline');

    expect(project.inputs.find((i) => i.id === 'demo-virtual')?.demoKind).toBe('virtual');
    expect(project.inputs.find((i) => i.id === 'video-1')).toMatchObject({ assetId: 'asset-main', loop: false, playbackRate: 1.5 });
    expect(project.inputs.find((i) => i.id === 'camera-key')?.chroma).toMatchObject({ enabled: true, background: 'skyline', tolerance: 0.4, spill: 0.3 });

    expect(project.inputs.find((i) => i.id === 'title-lower')?.title).toMatchObject({
      kind: 'lower', style: 'glass', heading: 'Earlier Anchor', subheading: 'LIVE', kicker: '',
    });
    expect(project.inputs.find((i) => i.id === 'title-score')?.title).toMatchObject({
      kind: 'score', home: 'NORTH', away: 'SOUTH', homeScore: 3, awayScore: 2, period: '', clock: '', subheading: 'MATCH DAY',
    });
    expect(project.inputs.find((i) => i.id === 'title-ticker')?.title).toMatchObject({
      kind: 'ticker', text: 'Headline from main', kicker: 'BREAKING',
    });
    expect(project.inputs.find((i) => i.id === 'title-ident')?.title).toMatchObject({
      kind: 'ident', heading: 'MAIN SHOW', kicker: 'YOUR TAGLINE',
    });
    const headingOnlyScore = project.inputs.find((i) => i.id === 'title-score-heading')?.title;
    expect(headingOnlyScore).toMatchObject({ kind: 'score', subheading: 'DERBY DAY', heading: '', period: '', clock: '' });

    // Round-tripping through this branch keeps the label and does not duplicate the ident tagline.
    const exportedAgain = JSON.parse(serializeProject(project));
    const identAgain = exportedAgain.project.inputs.find((input: { id: string }) => input.id === 'title-ident').title;
    expect(identAgain).toMatchObject({ heading: 'MAIN SHOW', subheading: 'YOUR TAGLINE' });
    const scoreAgain = exportedAgain.project.inputs.find((input: { id: string }) => input.id === 'title-score-heading').title;
    expect(scoreAgain).toMatchObject({ heading: '', subheading: 'DERBY DAY' });
    const reopened = parseProjectFile(JSON.stringify(exportedAgain));
    expect(reopened.inputs.find((i) => i.id === 'title-ident')?.title).toMatchObject({ heading: 'MAIN SHOW', kicker: 'YOUR TAGLINE' });
    expect(reopened.inputs.find((i) => i.id === 'title-score-heading')?.title).toMatchObject({ subheading: 'DERBY DAY' });

    const scene = project.inputs.find((i) => i.id === 'scene-talk');
    expect(scene?.type).toBe('scene');
    expect(scene?.sceneLayers).toEqual([
      { inputId: 'demo-virtual', preset: 'pip-bottom-right', opacity: 1 },
      { inputId: 'title-lower', preset: 'lower-third', opacity: 1 },
      { inputId: 'color-slate', preset: 'custom', opacity: 0.5, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
    ]);
    expect(project.overlays).toEqual(['title-lower', null, null, null]);
    expect(project.overlayActive).toEqual([true, false, false, false]);
    expect(project.transitionType).toBe('fade');
  });

  it('keeps this version’s extra fields through the interchange file', () => {
    const seed = createSeedProject();
    const video: InputDef = {
      id: 'video-rich', type: 'video', name: 'Rich Clip', hasAudio: true, volume: 0.8, muted: false, assetId: 'asset-rich',
      loop: false, playbackRate: 1.75, effects: { brightness: 110, contrast: 95, saturation: 120 },
      chroma: { enabled: true, color: '#00b140', tolerance: 0.4, spill: 0.3, background: 'virtual' },
    };
    const title: InputDef = {
      id: 'title-rich', type: 'title', name: 'Ticker', hasAudio: false, volume: 1, muted: false, overlayPreset: 'pip-left',
      title: { kind: 'ticker', accent: '#ff5d6c', style: 'bold', kicker: 'LIVE', text: 'Round trip headline' },
    };
    const score: InputDef = {
      id: 'title-rich-score', type: 'title', name: 'Score', hasAudio: false, volume: 1, muted: false,
      title: { kind: 'score', accent: '#ffb340', style: 'glass', home: 'NORTH', away: 'SOUTH', homeScore: 4, awayScore: 3, period: '3RD', clock: '01:10', subheading: 'MATCH DAY' },
    };
    const scene: InputDef = {
      id: 'scene-rich', type: 'scene', name: 'Rich Scene', hasAudio: false, volume: 1, muted: false,
      sceneLayers: [
        { inputId: 'video-rich', preset: 'custom', opacity: 0.8, box: { x: 0.12, y: 0.2, w: 0.4, h: 0.5 } },
        { inputId: 'title-lower', preset: 'lower-third', opacity: 1 },
      ],
    };
    const project = projectWith([...seed.inputs, video, title, score, scene], {
      transitionType: 'slideV',
      overlays: ['video-rich', 'title-rich', null, null],
      overlayActive: [true, true, false, false],
      settings: { ...seed.settings, transitionDurationMs: 1200, fps: 60 },
    });

    const reopened = parseProjectFile(serializeProject(project));
    expect(reopened.transitionType).toBe('slideV');
    expect(reopened.settings).toMatchObject({ transitionDurationMs: 1200, fps: 60 });
    expect(reopened.inputs.find((i) => i.id === 'video-rich')).toMatchObject({
      loop: false,
      playbackRate: 1.75,
      effects: { brightness: 110, contrast: 95, saturation: 120 },
      chroma: { enabled: true, background: 'virtual' },
    });
    expect(reopened.inputs.find((i) => i.id === 'title-rich')).toMatchObject({ overlayPreset: 'pip-left' });
    expect(reopened.inputs.find((i) => i.id === 'title-rich')?.title).toMatchObject({ kind: 'ticker', kicker: 'LIVE', text: 'Round trip headline' });
    expect(reopened.inputs.find((i) => i.id === 'title-rich-score')?.title).toMatchObject({ period: '3RD', clock: '01:10', subheading: 'MATCH DAY', heading: '' });
    expect(reopened.inputs.find((i) => i.id === 'scene-rich')?.sceneLayers?.[0]).toEqual({
      inputId: 'video-rich', preset: 'custom', opacity: 0.8, box: { x: 0.12, y: 0.2, w: 0.4, h: 0.5 },
    });
    expect(reopened.overlays).toEqual(['video-rich', 'title-rich', null, null]);
    expect(reopened.overlayActive).toEqual([true, true, false, false]);
  });

  it('still opens raw project files from the first build of this branch', () => {
    const legacy = createSeedProject();
    const reopened = parseProjectFile(JSON.stringify(legacy));
    expect(reopened.name).toBe('Evening Edition');
    expect(reopened.inputs.map((i) => i.id)).toEqual(legacy.inputs.map((i) => i.id));
    expect(reopened.overlays[0]).toBe('title-lower');
    expect(reopened.overlayActive[0]).toBe(true);
  });
});

describe('parseProjectFile validation', () => {
  it('rejects invalid JSON and projects with no usable inputs', () => {
    expect(() => parseProjectFile('not json')).toThrow('This file is not valid JSON.');
    expect(() => parseProjectFile('[]')).toThrow('empty or malformed');
    expect(() => parseProjectFile(JSON.stringify({ inputs: [] }))).toThrow('This project does not contain any usable inputs.');
    expect(() => parseProjectFile(JSON.stringify({ inputs: [{ type: 'unknown' }] }))).toThrow('does not contain any usable inputs');
    expect(() => parseProjectFile(JSON.stringify({ name: 'Nope' }))).toThrow('not a LumaCast project');
    expect(() => parseProjectFile(JSON.stringify({ format: 'lumacast', version: 9, project: {} }))).toThrow('version is not supported');
    expect(() => parseProjectFile(JSON.stringify({ format: 'lumacast', version: 1 }))).toThrow('missing its project data');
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

describe('optional Release 1.1 audio, bus and Output 2 fields', () => {
  const fullAudio: ChannelAudio = {
    gainDb: 6,
    eq: { low: 3, mid: -2, high: 4.5 },
    compressor: { enabled: true, threshold: -30, ratio: 6 },
    gate: { enabled: true, threshold: -55, releaseMs: 300 },
    routing: { master: true, a: true, b: false },
  };

  it('omits the new fields from saved files when nothing changed', () => {
    const raw = serializeProject(createSeedProject());
    const file = JSON.parse(raw);
    expect(file.project.settings.transitionMs).toBe(700);
    expect(file.project.settings.audioBuses).toBeUndefined();
    expect(file.project.settings.output2).toBeUndefined();
    expect(file.project.inputs.every((input: Record<string, unknown>) => !('audio' in input))).toBe(true);

    const reopened = parseProjectFile(raw);
    expect(reopened.settings.audioBuses).toBeUndefined();
    expect(reopened.settings.output2).toBeUndefined();
    expect(reopened.inputs.every((input) => input.audio === undefined)).toBe(true);
    expect(reopened.settings).toMatchObject({ width: 1280, height: 720, fps: 30, transitionDurationMs: 700 });
  });

  it('keeps channel audio, buses and Output 2 through save and open beside earlier-build fields', () => {
    const seed = createSeedProject();
    const pad = seed.inputs.find((input) => input.name === 'Control Room Pad');
    expect(pad).toBeTruthy();
    const project: Project = {
      ...seed,
      inputs: seed.inputs.map((input) => (input.id === pad!.id ? { ...input, audio: fullAudio } : input)),
      settings: {
        ...seed.settings,
        audioBuses: { aVolume: 0.6, bVolume: 0.82, headphoneVolume: 0.7, headphoneCue: 'a' },
        output2: { source: 'input', inputId: 'demo-wide' },
      },
    };

    const raw = serializeProject(project);
    const file = JSON.parse(raw);
    const exported = file.project;
    expect(file.format).toBe('lumacast');
    expect(file.version).toBe(1);
    // Fields the earlier build reads are still in place.
    expect(exported.settings.transitionMs).toBe(700);
    expect(exported.settings.width).toBe(1280);
    expect(exported.overlays[0]).toEqual({ id: 'overlay-1', inputId: 'title-lower', active: true });
    expect(exported.inputs.every((input: { type: string }) => EARLIER_INPUT_TYPES.includes(input.type))).toBe(true);
    // Extra fields ride along for this version.
    expect(exported.settings.audioBuses).toEqual(project.settings.audioBuses);
    expect(exported.settings.output2).toEqual({ source: 'input', inputId: 'demo-wide' });
    expect(exported.inputs.find((input: { id: string }) => input.id === pad!.id).audio).toEqual(fullAudio);

    const reopened = parseProjectFile(raw);
    expect(reopened.inputs.find((input) => input.id === pad!.id)?.audio).toEqual(fullAudio);
    expect(reopened.settings.audioBuses).toEqual(project.settings.audioBuses);
    expect(reopened.settings.output2).toEqual({ source: 'input', inputId: 'demo-wide' });
    expect(reopened.inputs.filter((input) => input.audio !== undefined)).toHaveLength(1);
  });

  it('clamps out-of-range audio and bus values from a hand-edited file', () => {
    const raw = {
      format: 'lumacast',
      version: 1,
      project: {
        name: 'Hand edited',
        inputs: [
          {
            id: 'demo-a',
            type: 'demo',
            name: 'Feed A',
            demoKind: 'wide',
            hasAudio: true,
            volume: 1,
            muted: false,
            audio: {
              gainDb: 99,
              eq: { low: -40, mid: 20, high: 2.345 },
              compressor: { enabled: true, threshold: -120, ratio: 500 },
              gate: { enabled: 'yes', threshold: 12, releaseMs: 99999 },
              routing: { master: false, a: 'yes', b: true },
            },
          },
          { id: 'demo-b', type: 'demo', name: 'Feed B', demoKind: 'bars' },
        ],
        programId: 'demo-a',
        previewId: 'demo-b',
        settings: {
          audioBuses: { aVolume: 5, bVolume: -2, headphoneVolume: 3, headphoneCue: 'c' },
          output2: { source: 'preview', inputId: 'ignored' },
        },
      },
    };
    const project = parseProjectFile(JSON.stringify(raw));
    expect(project.inputs[0].audio).toEqual({
      gainDb: 24,
      eq: { low: -15, mid: 15, high: 2.35 },
      compressor: { enabled: true, threshold: -60, ratio: 20 },
      gate: { enabled: false, threshold: 0, releaseMs: 1000 },
      routing: { master: false, a: false, b: true },
    });
    expect(project.inputs[1].audio).toBeUndefined();
    expect(project.settings.audioBuses).toEqual({ aVolume: 1, bVolume: 0, headphoneVolume: 1, headphoneCue: 'master' });
    expect(project.settings.output2).toEqual({ source: 'preview' });
  });

  it('resets an Output 2 input reference to Program when that input is missing', () => {
    const seed = createSeedProject();
    const pad = seed.inputs.find((input) => input.name === 'Control Room Pad')!;
    const project: Project = {
      ...seed,
      inputs: seed.inputs.filter((input) => input.id !== pad.id),
      settings: { ...seed.settings, output2: { source: 'input', inputId: pad.id } },
    };
    const file = JSON.parse(serializeProject(project));
    expect(file.project.settings.output2).toEqual({ source: 'program' });
    expect(parseProjectFile(JSON.stringify(file)).settings.output2).toEqual({ source: 'program' });

    // A hand-edited file that points at a missing input is also repaired on open.
    const raw = JSON.parse(serializeProject(createSeedProject()));
    raw.project.settings.output2 = { source: 'input', inputId: 'missing-input' };
    expect(parseProjectFile(JSON.stringify(raw)).settings.output2).toEqual({ source: 'program' });
  });
});

describe('optional clip transport, Master limiter, bitrate and microphone fields', () => {
  it('omits the new fields from saved files when nothing changed', () => {
    const seed = createSeedProject();
    const video: InputDef = {
      id: 'video-plain', type: 'video', name: 'Plain Clip', hasAudio: true, volume: 0.8, muted: false,
      assetId: 'asset-plain', loop: false, playbackRate: 1, restartOnTake: false,
    };
    const raw = serializeProject(projectWith([...seed.inputs, video]));
    const file = JSON.parse(raw);
    expect(file.project.settings.masterLimiter).toBeUndefined();
    expect(file.project.settings.encoding).toBeUndefined();
    const savedVideo = file.project.inputs.find((input: { id: string }) => input.id === 'video-plain');
    expect(savedVideo).toBeTruthy();
    expect('restartOnTake' in savedVideo).toBe(false);

    const reopened = parseProjectFile(raw);
    expect(reopened.settings.masterLimiter).toBeUndefined();
    expect(reopened.settings.encoding).toBeUndefined();
    expect(reopened.inputs.find((input) => input.id === 'video-plain')?.restartOnTake).toBeUndefined();
  });

  it('keeps Restart on take, Master limiter and bitrate settings through save and open', () => {
    const seed = createSeedProject();
    const video: InputDef = {
      id: 'video-rich', type: 'video', name: 'Take Clip', hasAudio: true, volume: 0.8, muted: false,
      assetId: 'asset-rich', loop: true, playbackRate: 1.25, restartOnTake: true,
    };
    const project = projectWith([...seed.inputs, video], {
      settings: {
        ...seed.settings,
        masterLimiter: { enabled: true, threshold: -12 },
        encoding: { recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 },
      },
    });

    const raw = serializeProject(project);
    const file = JSON.parse(raw);
    expect(file.format).toBe('lumacast');
    expect(file.version).toBe(1);
    expect(file.project.settings.masterLimiter).toEqual({ enabled: true, threshold: -12 });
    expect(file.project.settings.encoding).toEqual({ recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 });
    expect(file.project.inputs.find((input: { id: string }) => input.id === 'video-rich').restartOnTake).toBe(true);
    // Earlier-build fields stay in place beside the new ones.
    expect(file.project.settings.transitionMs).toBe(700);
    expect(file.project.settings.width).toBe(1280);

    const reopened = parseProjectFile(raw);
    expect(reopened.inputs.find((input) => input.id === 'video-rich')).toMatchObject({
      loop: true, playbackRate: 1.25, restartOnTake: true, assetId: 'asset-rich',
    });
    expect(reopened.inputs.find((input) => input.id === 'title-lower')?.restartOnTake).toBeUndefined();
    expect(reopened.settings.masterLimiter).toEqual({ enabled: true, threshold: -12 });
    expect(reopened.settings.encoding).toEqual({ recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 });
  });

  it('clamps hand-edited limiter, bitrate and Restart on take values on open', () => {
    const raw = JSON.parse(serializeProject(createSeedProject()));
    raw.project.settings.masterLimiter = { enabled: 'yes', threshold: -90 };
    raw.project.settings.encoding = { recordBitrateKbps: 99999, streamMaxBitrateKbps: 7600 };
    raw.project.inputs.push({ id: 'video-hand', type: 'video', name: 'Hand Clip', assetId: 'asset-hand', hasAudio: true, restartOnTake: 'yes' });
    raw.project.inputs.push({ id: 'video-hand-on', type: 'video', name: 'Hand Clip On', assetId: 'asset-hand-2', hasAudio: true, restartOnTake: true });
    const project = parseProjectFile(JSON.stringify(raw));
    expect(project.settings.masterLimiter).toEqual({ enabled: false, threshold: -36 });
    expect(project.settings.encoding).toEqual({ recordBitrateKbps: 20000, streamMaxBitrateKbps: 8000 });
    expect(project.inputs.find((input) => input.id === 'video-hand')?.restartOnTake).toBeUndefined();
    expect(project.inputs.find((input) => input.id === 'video-hand-on')?.restartOnTake).toBe(true);
  });

  it('omits explicit default limiter and bitrate values on open and save, and uses 1080p defaults for partial data', () => {
    const raw = JSON.parse(serializeProject(createSeedProject()));
    raw.project.settings.width = 1920;
    raw.project.settings.height = 1080;
    raw.project.settings.masterLimiter = { enabled: false, threshold: -6 };
    raw.project.settings.encoding = { recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 };
    const project = parseProjectFile(JSON.stringify(raw));
    expect(project.settings.width).toBe(1920);
    expect(project.settings.height).toBe(1080);
    expect(project.settings.masterLimiter).toBeUndefined();
    expect(project.settings.encoding).toBeUndefined();
    const saved = JSON.parse(serializeProject(project));
    expect(saved.project.settings.masterLimiter).toBeUndefined();
    expect(saved.project.settings.encoding).toBeUndefined();

    const inMemory = {
      ...createSeedProject(),
      settings: {
        ...createSeedProject().settings,
        masterLimiter: { enabled: false, threshold: -6 },
        encoding: { recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 },
      },
    };
    const inMemoryFile = JSON.parse(serializeProject(inMemory));
    expect(inMemoryFile.project.settings.masterLimiter).toBeUndefined();
    expect(inMemoryFile.project.settings.encoding).toBeUndefined();

    const partial = JSON.parse(serializeProject(createSeedProject()));
    partial.project.settings.width = 1920;
    partial.project.settings.height = 1080;
    partial.project.settings.encoding = { streamMaxBitrateKbps: 6000 };
    const partialProject = parseProjectFile(JSON.stringify(partial));
    expect(partialProject.settings.encoding).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 6000 });
  });

  it('opens an earlier-main file that has none of the new fields', () => {
    const earlier = {
      format: 'lumacast',
      version: 1,
      project: {
        name: 'Earlier Transport',
        inputs: [
          { id: 'video-old', name: 'Old Clip', type: 'video', assetId: 'asset-old', volume: 0.8, muted: false, solo: false, hasAudio: true, loop: true, playbackRate: 1, createdAt: 1 },
          { id: 'color-old', name: 'Old Slate', type: 'color', color: '#102030', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1 },
        ],
        programId: 'video-old',
        previewId: 'color-old',
        settings: { width: 1280, height: 720, fps: 30, transitionMs: 700, masterVolume: 0.8, autoFollow: false },
      },
    };
    const project = parseProjectFile(JSON.stringify(earlier));
    expect(project.inputs.find((input) => input.id === 'video-old')).toMatchObject({ assetId: 'asset-old', loop: true, playbackRate: 1 });
    expect(project.inputs[0].restartOnTake).toBeUndefined();
    expect(project.settings.masterLimiter).toBeUndefined();
    expect(project.settings.encoding).toBeUndefined();
    const file = JSON.parse(serializeProject(project));
    expect(file.project.inputs.every((input: { type: string }) => EARLIER_INPUT_TYPES.includes(input.type))).toBe(true);
    expect(file.project.inputs.some((input: Record<string, unknown>) => 'restartOnTake' in input)).toBe(false);
    expect(file.project.settings.masterLimiter).toBeUndefined();
    expect(file.project.settings.encoding).toBeUndefined();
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
