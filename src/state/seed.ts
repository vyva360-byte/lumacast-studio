import type { DemoKind, InputDef, Project, TitleData, TitleKind } from '../types';

export function makeDefaultTitle(kind: TitleKind): TitleData {
  switch (kind) {
    case 'score':
      return {
        kind: 'score',
        accent: '#ffb340',
        style: 'glass',
        home: 'NORTH',
        away: 'SOUTH',
        homeScore: 2,
        awayScore: 1,
        period: '2ND',
        clock: '08:42',
      };
    case 'ticker':
      return {
        kind: 'ticker',
        accent: '#ff5d6c',
        style: 'bold',
        text: 'Breaking news and live updates roll across this ticker · Add your own headline in the control panel',
      };
    case 'ident':
      return {
        kind: 'ident',
        accent: '#c8f560',
        style: 'glass',
        kicker: 'ORIGINAL LIVE',
        heading: 'LUMACAST',
      };
    case 'lower':
    default:
      return {
        kind: 'lower',
        accent: '#c8f560',
        style: 'bold',
        kicker: 'LIVE FROM STUDIO 4',
        heading: 'Maya Chen',
        subheading: 'Evening Edition · 7 PM',
      };
  }
}

export function makeTitleInput(kind: TitleKind, name?: string): InputDef {
  const defaultNames: Record<TitleKind, string> = {
    lower: 'Lower Third',
    score: 'Scoreboard',
    ticker: 'News Ticker',
    ident: 'Station Ident',
  };
  return {
    id: `title-${kind}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'title',
    name: name ?? defaultNames[kind],
    hasAudio: false,
    volume: 1,
    muted: false,
    title: makeDefaultTitle(kind),
    overlayPreset: 'full',
  };
}

export function makeDemoInput(kind: DemoKind, index = 1): InputDef {
  const names: Record<DemoKind, string> = {
    wide: 'Studio Wide',
    skyline: 'Skyline Live',
    guest: 'Guest Camera',
    virtual: 'Virtual Set',
    bars: 'Test Bars',
    countdown: 'Show Countdown',
    pad: 'Control Room Pad',
  };
  const isPad = kind === 'pad';
  return {
    id: `demo-${kind}-${Math.random().toString(36).slice(2, 7)}`,
    type: isPad ? 'audio' : 'demo',
    name: index > 1 ? `${names[kind]} ${index}` : names[kind],
    demoKind: kind,
    hasAudio: isPad,
    volume: isPad ? 0.4 : 1,
    muted: isPad,
  };
}

export function createSeedProject(): Project {
  const inputs: InputDef[] = [
    {
      id: 'demo-wide',
      type: 'demo',
      name: 'Studio Wide',
      demoKind: 'wide',
      hasAudio: false,
      volume: 1,
      muted: false,
    },
    {
      id: 'demo-skyline',
      type: 'demo',
      name: 'Skyline Live',
      demoKind: 'skyline',
      hasAudio: false,
      volume: 1,
      muted: false,
    },
    {
      id: 'demo-guest',
      type: 'demo',
      name: 'Guest Camera',
      demoKind: 'guest',
      hasAudio: false,
      volume: 1,
      muted: false,
    },
    {
      id: 'demo-bars',
      type: 'demo',
      name: 'Test Bars',
      demoKind: 'bars',
      hasAudio: false,
      volume: 1,
      muted: false,
    },
    {
      id: 'demo-countdown',
      type: 'demo',
      name: 'Show Countdown',
      demoKind: 'countdown',
      hasAudio: false,
      volume: 1,
      muted: false,
    },
    {
      id: 'title-lower',
      type: 'title',
      name: 'Lower Third',
      hasAudio: false,
      volume: 1,
      muted: false,
      overlayPreset: 'full',
      title: {
        kind: 'lower',
        accent: '#c8f560',
        style: 'bold',
        kicker: 'LIVE FROM STUDIO 4',
        heading: 'Maya Chen',
        subheading: 'Evening Edition · 7 PM',
      },
    },
    {
      id: 'title-score',
      type: 'title',
      name: 'Scoreboard',
      hasAudio: false,
      volume: 1,
      muted: false,
      overlayPreset: 'pip-left',
      title: {
        kind: 'score',
        accent: '#ffb340',
        style: 'glass',
        home: 'NORTH',
        away: 'SOUTH',
        homeScore: 2,
        awayScore: 1,
        period: '2ND',
        clock: '08:42',
      },
    },
    {
      id: 'title-ticker',
      type: 'title',
      name: 'News Ticker',
      hasAudio: false,
      volume: 1,
      muted: false,
      overlayPreset: 'full',
      title: {
        kind: 'ticker',
        accent: '#ff5d6c',
        style: 'bold',
        text: 'MARKETS CLOSE HIGHER  •  CLEAR SKIES TONIGHT  •  NEXT: THE LATE DEBRIEF AT NINE  •  TRAFFIC MOVING FREELY ON ALL ROUTES',
      },
    },
    {
      id: 'scene-split',
      type: 'scene',
      name: 'Split Screen',
      hasAudio: false,
      volume: 1,
      muted: false,
      sceneLayers: [
        { inputId: 'demo-wide', preset: 'half-left', opacity: 1 },
        { inputId: 'demo-skyline', preset: 'half-right', opacity: 1 },
      ],
    },
    {
      id: 'scene-pip',
      type: 'scene',
      name: 'Anchor + Guest',
      hasAudio: false,
      volume: 1,
      muted: false,
      sceneLayers: [
        { inputId: 'demo-wide', preset: 'full', opacity: 1 },
        { inputId: 'demo-guest', preset: 'pip', opacity: 1 },
      ],
    },
    {
      id: 'audio-pad',
      type: 'audio',
      name: 'Control Room Pad',
      demoKind: 'pad',
      hasAudio: true,
      volume: 0.4,
      muted: true,
    },
  ];

  return {
    version: 1,
    name: 'Evening Edition',
    settings: {
      width: 1280,
      height: 720,
      fps: 30,
      transitionDurationMs: 700,
      masterVolume: 0.82,
      autoFollow: false,
    },
    inputs,
    previewId: 'demo-skyline',
    programId: 'demo-wide',
    overlays: ['title-lower', null, null, null],
    overlayActive: [true, false, false, false],
    transitionType: 'fade',
    creator: {
      timeline: [],
      captions: [],
      captionLanguages: [],
      activeCaptionLanguage: 'en',
      recoveryEnabled: true,
    },
  };
}
