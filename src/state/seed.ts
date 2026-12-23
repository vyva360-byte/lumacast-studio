import { LAYER_PRESETS } from '../constants';
import type { InputDef, LayerDef, Project, TitleData } from '../types';
import { uid } from '../lib/utils';

export function makeDefaultTitle(kind: TitleData['kind'] = 'lower'): TitleData {
  return {
    kind,
    style: 'bold',
    heading: 'Maya Chen',
    subheading: 'LIVE FROM THE STUDIO',
    home: 'HOME',
    away: 'AWAY',
    homeScore: 0,
    awayScore: 0,
    accent: '#c8f560',
  };
}

function titleInput(id: string, name: string, kind: TitleData['kind'], heading: string, subheading: string): InputDef {
  return {
    id,
    name,
    type: 'title',
    volume: 0.8,
    muted: false,
    solo: false,
    hasAudio: false,
    title: { ...makeDefaultTitle(kind), heading, subheading },
    createdAt: Date.now(),
  };
}

function layer(inputId: string, preset: LayerDef['preset'] = 'full'): LayerDef {
  const box = preset === 'custom' ? LAYER_PRESETS.full : LAYER_PRESETS[preset];
  return {
    id: uid('layer'),
    inputId,
    preset,
    ...box,
    opacity: 1,
  };
}

export function createSeedProject(): Project {
  const now = Date.now();
  const inputs: InputDef[] = [
    {
      id: 'demo-wide',
      name: 'Studio Wide',
      type: 'demo',
      demoKind: 'wide',
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
    {
      id: 'demo-skyline',
      name: 'City Skyline',
      type: 'demo',
      demoKind: 'skyline',
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
    {
      id: 'demo-guest',
      name: 'Remote Guest',
      type: 'demo',
      demoKind: 'guest',
      volume: 0.85,
      muted: false,
      solo: false,
      hasAudio: true,
      createdAt: now,
    },
    {
      id: 'demo-bars',
      name: 'Colour Bars',
      type: 'demo',
      demoKind: 'bars',
      volume: 0.4,
      muted: true,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
    {
      id: 'demo-countdown',
      name: 'Countdown',
      type: 'demo',
      demoKind: 'countdown',
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
    {
      id: 'demo-virtual',
      name: 'Virtual Set',
      type: 'demo',
      demoKind: 'virtual',
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
    titleInput('title-lower', 'Lower Third', 'lower', 'Maya Chen', 'LIVE FROM THE STUDIO'),
    titleInput('title-score', 'Scoreboard', 'score', 'MATCH DAY', 'LIVE'),
    titleInput('title-ticker', 'News Ticker', 'ticker', 'LumaCast Studio launches browser-native live production', 'BREAKING NEWS'),
    {
      id: 'color-slate',
      name: 'Slate', type: 'color',
      color: '#101a26',
      volume: 0.8,
      muted: true,
      solo: false,
      hasAudio: false,
      createdAt: now,
    },
  ];

  const scenes: Project['scenes'] = [
    {
      id: 'scene-talk',
      name: 'Talk Show',
      createdAt: now,
      layers: [
        layer('demo-wide'),
        { ...layer('title-lower', 'lower-third'), id: uid('layer') },
      ],
    },
    {
      id: 'scene-split',
      name: 'Split Screen',
      createdAt: now,
      layers: [
        layer('demo-skyline', 'split-left'),
        layer('demo-guest', 'split-right'),
      ],
    },
  ];

  return {
    id: uid('project'),
    name: 'Evening Show',
    inputs: [...inputs, ...scenes.map((scene) => ({
      id: scene.id,
      name: scene.name,
      type: 'scene' as const,
      sceneId: scene.id,
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: now,
    }))],
    scenes,
    overlays: Array.from({ length: 4 }, (_, index) => ({
      id: `overlay-${index + 1}`,
      inputId: null,
      active: false,
    })),
    previewId: 'demo-skyline',
    programId: 'demo-wide',
    settings: {
      width: 1280,
      height: 720,
      fps: 30,
      transitionMs: 700,
      masterVolume: 0.82,
      autoFollow: true,
    },
    createdAt: now,
    updatedAt: now,
  };
}