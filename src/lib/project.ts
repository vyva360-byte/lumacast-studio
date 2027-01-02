import { cloneChannelAudio, isDefaultMasterLimiter, normalizeAudioBuses, normalizeChannelAudio, normalizeMasterLimiter } from './audio';
import { LAYER_PRESETS, TRANSITION_LABELS } from './constants';
import { isDefaultEncoding, normalizeEncoding } from './encoding';
import { normalizeOutput2 } from './outputs';
import { clamp, presetBox, uid } from './utils';
import { makeDefaultTitle } from '../state/seed';
import type {
  Box,
  CaptionCue,
  ChromaSettings,
  CreatorState,
  DemoKind,
  EffectsSettings,
  InputDef,
  InputType,
  LayerPreset,
  Project,
  ProjectSettings,
  SceneLayer,
  TimelineClip,
  TitleData,
  TitleKind,
  TransitionType,
} from '../types';

const INPUT_TYPES: InputType[] = ['camera', 'screen', 'video', 'image', 'audio', 'mic', 'color', 'title', 'scene', 'replay', 'demo'];
const TITLE_KINDS: TitleKind[] = ['lower', 'score', 'ticker', 'ident'];
const DEMO_KINDS: DemoKind[] = ['wide', 'skyline', 'guest', 'virtual', 'bars', 'countdown', 'pad'];
const LIVE_ONLY_TYPES: InputType[] = ['camera', 'screen', 'mic', 'replay'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePreset(value: unknown, fallback: LayerPreset = 'full'): LayerPreset {
  return typeof value === 'string' && value in LAYER_PRESETS ? (value as LayerPreset) : fallback;
}

/** Maps layout preset names from the earlier LumaCast Studio build on main. */
function presetFromEarlierBuild(value: unknown): LayerPreset | null {
  switch (value) {
    case 'pip-tr':
      return 'pip';
    case 'pip-tl':
      return 'pip-left';
    case 'pip-bl':
      return 'pip-bottom-left';
    case 'pip-br':
      return 'pip-bottom-right';
    case 'split-left':
      return 'half-left';
    case 'split-right':
      return 'half-right';
    case 'lower-third':
      return 'lower-third';
    case 'custom':
      return 'custom';
    case 'full':
      return 'full';
    default:
      return null;
  }
}

function normalizeSettings(raw: unknown): ProjectSettings {
  const s = isRecord(raw) ? raw : {};
  const width = clamp(Number(s.width) || 1280, 640, 3840);
  const height = clamp(Number(s.height) || 720, 360, 2160);
  const cleanWidth = Math.round(width / 2) * 2;
  const cleanHeight = Math.round(height / 2) * 2;
  const rawTransition = s.transitionDurationMs ?? s.transitionMs;
  const audioBuses = normalizeAudioBuses(s.audioBuses);
  const output2 = normalizeOutput2(s.output2);
  const rawLimiter = normalizeMasterLimiter(s.masterLimiter);
  const masterLimiter = isDefaultMasterLimiter(rawLimiter) ? undefined : rawLimiter;
  const rawEncoding = normalizeEncoding(s.encoding, cleanWidth, cleanHeight);
  const encoding = isDefaultEncoding(rawEncoding, cleanWidth, cleanHeight) ? undefined : rawEncoding;
  return {
    width: cleanWidth,
    height: cleanHeight,
    fps: clamp(Math.round(Number(s.fps) || 30), 24, 60),
    transitionDurationMs: clamp(Math.round(Number(rawTransition) || 700), 100, 4000),
    masterVolume: clamp(typeof s.masterVolume === 'number' ? s.masterVolume : 0.82),
    autoFollow: Boolean(s.autoFollow),
    ...(audioBuses ? { audioBuses } : {}),
    ...(output2 ? { output2 } : {}),
    ...(masterLimiter ? { masterLimiter } : {}),
    ...(encoding ? { encoding } : {}),
  };
}

function normalizeTitle(raw: unknown, type: InputType): TitleData | undefined {
  if (type !== 'title') return undefined;
  const r = isRecord(raw) ? raw : {};
  const kind = TITLE_KINDS.includes(r.kind as TitleKind) ? (r.kind as TitleKind) : 'lower';
  const base = makeDefaultTitle(kind);
  const style = r.style === 'bold' || r.style === 'minimal' || r.style === 'glass' ? r.style : base.style;
  const str = (key: string, max: number): string => (typeof r[key] === 'string' ? (r[key] as string).slice(0, max) : '');
  const title: TitleData = {
    kind,
    style,
    accent: typeof r.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(r.accent) ? r.accent : base.accent,
    homeScore: Number.isFinite(Number(r.homeScore)) ? Math.max(0, Math.min(999, Math.round(Number(r.homeScore)))) : base.homeScore,
    awayScore: Number.isFinite(Number(r.awayScore)) ? Math.max(0, Math.min(999, Math.round(Number(r.awayScore)))) : base.awayScore,
  };

  if (kind === 'score') {
    const ours = Object.prototype.hasOwnProperty.call(r, 'period') || Object.prototype.hasOwnProperty.call(r, 'clock');
    title.home = str('home', 16);
    title.away = str('away', 16);
    title.heading = str('heading', 160);
    title.period = str('period', 10);
    title.clock = str('clock', 8);
    if (ours) {
      title.subheading = str('subheading', 120);
    } else {
      // The earlier build had one label line under the score and no period or clock fields.
      title.subheading = str('subheading', 120) || str('heading', 120);
      title.heading = '';
    }
  } else if (kind === 'ticker') {
    // The earlier build stored ticker copy in heading and its label in subheading.
    title.text = typeof r.text === 'string' ? r.text.slice(0, 260) : (typeof r.heading === 'string' ? r.heading.slice(0, 260) : base.text ?? '');
    title.kicker = typeof r.kicker === 'string' ? r.kicker.slice(0, 14) : (typeof r.subheading === 'string' ? r.subheading.slice(0, 14) : '');
    title.heading = str('heading', 160);
    title.subheading = str('subheading', 160);
  } else {
    // The earlier build drew an ident tagline from subheading; this version stores it as kicker.
    title.kicker = str('kicker', 44) || (kind === 'ident' && typeof r.subheading === 'string' ? r.subheading.slice(0, 44) : '');
    title.heading = str('heading', 160);
    title.subheading = kind === 'ident' ? '' : str('subheading', 160);
  }
  return title;
}

function normalizeChroma(raw: unknown): ChromaSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const bg = raw.background;
  let background: ChromaSettings['background'] = 'transparent';
  if (bg === 'virtual' || bg === 'studio' || bg === 'skyline' || bg === 'transparent') {
    background = bg;
  } else if (raw.virtualBackground === 'gradient') {
    background = 'virtual';
  } else if (raw.virtualBackground === 'sky') {
    background = 'skyline';
  } else if (raw.virtualBackground === 'studio') {
    background = 'studio';
  }
  return {
    enabled: Boolean(raw.enabled),
    color: typeof raw.color === 'string' ? raw.color : '#00b140',
    tolerance: clamp(Number(raw.tolerance) || 0.34, 0.02, 1),
    spill: clamp(typeof raw.spill === 'number' ? raw.spill : 0.45, 0, 1),
    background,
  };
}

function normalizeEffects(raw: unknown): EffectsSettings | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    brightness: clamp(Number(raw.brightness) || 100, 0, 200),
    contrast: clamp(Number(raw.contrast) || 100, 0, 200),
    saturation: clamp(Number(raw.saturation) || 100, 0, 200),
  };
}

function parseBox(raw: unknown): Box | null {
  if (!isRecord(raw)) return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const w = Number(raw.w ?? raw.width);
  const h = Number(raw.h ?? raw.height);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  return {
    x: clamp(x, -1, 2),
    y: clamp(y, -1, 2),
    w: clamp(w, 0.02, 2),
    h: clamp(h, 0.02, 2),
  };
}

function normalizeSceneLayers(raw: unknown): SceneLayer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .map((layer) => {
      const own = typeof layer.preset === 'string' && layer.preset in LAYER_PRESETS ? (layer.preset as LayerPreset) : null;
      const preset = own ?? presetFromEarlierBuild(layer.preset) ?? 'full';
      const normalized: SceneLayer = {
        inputId: typeof layer.inputId === 'string' ? layer.inputId : '',
        preset,
        opacity: clamp(typeof layer.opacity === 'number' ? layer.opacity : 1),
      };
      if (preset === 'custom') {
        // Current files put the box on `layer.box`. Earlier files put x/y/width/height on the layer itself.
        const box = parseBox(layer.box) ?? parseBox(layer);
        if (box) normalized.box = box;
      }
      return normalized;
    })
    .filter((layer) => layer.inputId.length > 0);
}

function normalizeInput(raw: unknown): InputDef | null {
  if (!isRecord(raw)) return null;
  const type = INPUT_TYPES.includes(raw.type as InputType) ? (raw.type as InputType) : null;
  if (!type) return null;
  const demoKind = DEMO_KINDS.includes(raw.demoKind as DemoKind) ? (raw.demoKind as DemoKind) : undefined;
  const input: InputDef = {
    id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : uid(type),
    type,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 80) : 'Untitled input',
    hasAudio: Boolean(raw.hasAudio),
    volume: clamp(typeof raw.volume === 'number' ? raw.volume : 0.85),
    muted: Boolean(raw.muted),
    solo: Boolean(raw.solo),
  };
  if (demoKind) input.demoKind = demoKind;
  if (typeof raw.color === 'string') input.color = raw.color;
  if (typeof raw.assetId === 'string') input.assetId = raw.assetId;
  if (typeof raw.fileName === 'string') input.fileName = raw.fileName;
  if (typeof raw.kenBurns === 'boolean') input.kenBurns = raw.kenBurns;
  if (typeof raw.overlayPreset === 'string') input.overlayPreset = normalizePreset(raw.overlayPreset, type === 'title' ? 'full' : 'pip');
  if (typeof raw.replayClipId === 'string') input.replayClipId = raw.replayClipId;
  if (typeof raw.replaySpeed === 'number') input.replaySpeed = clamp(raw.replaySpeed, 0.1, 2);
  if (type === 'video') {
    input.loop = typeof raw.loop === 'boolean' ? raw.loop : true;
    input.playbackRate = Number.isFinite(Number(raw.playbackRate)) ? clamp(Number(raw.playbackRate), 0.25, 2) : 1;
    if (typeof raw.restartOnTake === 'boolean') input.restartOnTake = raw.restartOnTake;
  }
  const title = normalizeTitle(raw.title, type);
  if (title) input.title = title;
  const chroma = normalizeChroma(raw.chroma);
  if (chroma) input.chroma = chroma;
  const effects = normalizeEffects(raw.effects);
  if (effects) input.effects = effects;
  if (type === 'scene') input.sceneLayers = normalizeSceneLayers(raw.sceneLayers);
  const audio = normalizeChannelAudio(raw.audio);
  if (audio) input.audio = audio;
  if (LIVE_ONLY_TYPES.includes(type)) {
    input.loading = false;
    input.loadError = type !== 'scene';
  }
  if (type === 'audio' && demoKind === 'pad') input.hasAudio = true;
  return input;
}

export function emptyCreatorState(): CreatorState {
  return { timeline: [], captions: [], captionLanguages: [], activeCaptionLanguage: 'en', recoveryEnabled: true };
}

/** Reads creator timeline and caption data from a saved project, dropping clips with no input. */
function normalizeCreatorState(raw: Record<string, unknown>, inputs: InputDef[]): CreatorState {
  const rawTimeline = Array.isArray(raw.timeline) ? raw.timeline : [];
  const rawCaptions = Array.isArray(raw.captions) ? raw.captions : [];
  const timeline: TimelineClip[] = rawTimeline
    .map((entry, index) => {
      const value = isRecord(entry) ? entry : {};
      return {
        id: typeof value.id === 'string' && value.id ? value.id : `clip-${index + 1}`,
        inputId: typeof value.inputId === 'string' ? value.inputId : '',
        start: Number.isFinite(value.start) ? Math.max(0, Number(value.start)) : 0,
        duration: Number.isFinite(value.duration) ? Math.max(0.1, Number(value.duration)) : 0.1,
        offset: Number.isFinite(value.offset) ? Math.max(0, Number(value.offset)) : 0,
        gain: Number.isFinite(value.gain) ? clamp(Number(value.gain), 0, 1) : 1,
      };
    })
    .filter((clip) => clip.inputId && inputs.some((input) => input.id === clip.inputId));
  const captions: CaptionCue[] = rawCaptions.map((entry, index) => {
    const value = isRecord(entry) ? entry : {};
    const translations: Record<string, string> = {};
    if (isRecord(value.translations)) {
      for (const [language, text] of Object.entries(value.translations)) {
        if (typeof text === 'string') translations[language.slice(0, 24)] = text.slice(0, 600);
      }
    }
    return {
      id: typeof value.id === 'string' && value.id ? value.id.slice(0, 80) : `cue-${index + 1}`,
      start: Number.isFinite(value.start) ? Math.max(0, Number(value.start)) : 0,
      end: Number.isFinite(value.end) ? Math.max(0, Number(value.end)) : 0,
      text: typeof value.text === 'string' ? value.text.slice(0, 600) : '',
      lang: typeof value.lang === 'string' && value.lang ? value.lang.slice(0, 24) : 'en',
      translations,
    };
  });
  const captionLanguages = Array.isArray(raw.captionLanguages)
    ? raw.captionLanguages.filter((language): language is string => typeof language === 'string').map((language) => language.slice(0, 24))
    : [];
  return {
    timeline,
    captions,
    captionLanguages,
    activeCaptionLanguage: typeof raw.activeCaptionLanguage === 'string' ? raw.activeCaptionLanguage.slice(0, 24) : 'en',
    recoveryEnabled: raw.recoveryEnabled === undefined ? true : Boolean(raw.recoveryEnabled),
  };
}

export function cleanProjectReferences(project: Project): Project {
  const valid = new Set(project.inputs.map((i) => i.id));
  const visual = (id: string | null): string | null => (id && valid.has(id) ? id : null);
  const fallbackVisual = (exclude?: string | null): string | null =>
    project.inputs.find(
      (i) => i.id !== exclude && i.type !== 'title' && i.type !== 'audio' && i.type !== 'mic' && i.type !== 'replay',
    )?.id ??
    project.inputs.find((i) => i.id !== exclude && i.type !== 'audio' && i.type !== 'mic')?.id ??
    project.inputs.find((i) => i.id !== exclude)?.id ??
    null;

  const inputs = project.inputs.map((input) => {
    if (input.type !== 'scene' || !input.sceneLayers) return input;
    return { ...input, sceneLayers: input.sceneLayers.filter((layer) => valid.has(layer.inputId)) };
  });

  const overlays = [...project.overlays];
  const overlayActive = [...project.overlayActive];
  while (overlays.length < 4) overlays.push(null);
  while (overlayActive.length < 4) overlayActive.push(false);
  overlays.forEach((id, i) => {
    if (id && !valid.has(id)) {
      overlays[i] = null;
      overlayActive[i] = false;
    }
  });

  let programId = visual(project.programId);
  let previewId = visual(project.previewId);
  if (!programId) programId = fallbackVisual();
  if (!previewId) previewId = fallbackVisual(programId) ?? programId;

  let settings = project.settings;
  const output2 = settings.output2;
  if (output2?.source === 'input' && (!output2.inputId || !valid.has(output2.inputId))) {
    settings = { ...settings, output2: { source: 'program' } };
  }

  const creator = project.creator
    ? {
        ...project.creator,
        timeline: project.creator.timeline.filter((clip) => valid.has(clip.inputId)).map((clip) => ({ ...clip })),
        captions: project.creator.captions.map((cue) => ({
          ...cue,
          ...(cue.translations ? { translations: { ...cue.translations } } : {}),
        })),
        captionLanguages: [...project.creator.captionLanguages],
      }
    : undefined;

  return {
    ...project,
    version: 1,
    settings,
    inputs,
    programId,
    previewId,
    overlays: overlays.slice(0, 4),
    overlayActive: overlayActive.slice(0, 4),
    ...(creator ? { creator } : {}),
  };
}

/** Drops optional limiter and bitrate fields that match defaults so saved files stay small. */
function compactOptionalSettings(settings: ProjectSettings): ProjectSettings {
  const next: ProjectSettings = { ...settings };
  if (isDefaultMasterLimiter(settings.masterLimiter)) delete next.masterLimiter;
  else if (settings.masterLimiter) next.masterLimiter = { ...settings.masterLimiter };
  if (isDefaultEncoding(settings.encoding, settings.width, settings.height)) delete next.encoding;
  else if (settings.encoding) next.encoding = { ...settings.encoding };
  return next;
}

/** Removes runtime-only fields and unsavable live sources while keeping the internal project shape. */
export function cleanProjectForSave(project: Project): Project {
  const inputs: InputDef[] = [];
  for (const input of project.inputs) {
    if (LIVE_ONLY_TYPES.includes(input.type)) continue;
    const fileBacked = input.type === 'video' || input.type === 'image' || (input.type === 'audio' && input.demoKind !== 'pad');
    if (fileBacked && !input.assetId) continue;
    const copy: InputDef = {
      id: input.id,
      type: input.type,
      name: input.name,
      hasAudio: input.hasAudio,
      volume: input.volume,
      muted: input.muted,
      solo: false,
    };
    if (input.demoKind) copy.demoKind = input.demoKind;
    if (input.color) copy.color = input.color;
    if (input.assetId) copy.assetId = input.assetId;
    if (input.fileName) copy.fileName = input.fileName;
    if (typeof input.kenBurns === 'boolean') copy.kenBurns = input.kenBurns;
    if (input.overlayPreset) copy.overlayPreset = input.overlayPreset;
    if (input.title) copy.title = { ...input.title };
    if (input.chroma) copy.chroma = { ...input.chroma };
    if (input.effects) copy.effects = { ...input.effects };
    if (input.audio) copy.audio = cloneChannelAudio(input.audio);
    if (input.sceneLayers) copy.sceneLayers = input.sceneLayers.map((layer) => ({ ...layer, ...(layer.box ? { box: { ...layer.box } } : {}) }));
    if (input.type === 'video') {
      copy.loop = input.loop !== false;
      copy.playbackRate = clamp(input.playbackRate ?? 1, 0.25, 2);
      if (input.restartOnTake) copy.restartOnTake = true;
    }
    inputs.push(copy);
  }
  return cleanProjectReferences({ ...project, inputs, settings: compactOptionalSettings(project.settings) });
}

// ------------------------------------------------- interchange with earlier builds

function toEarlierPreset(preset: LayerPreset): string {
  switch (preset) {
    case 'pip':
      return 'pip-tr';
    case 'pip-left':
      return 'pip-tl';
    case 'pip-bottom-left':
      return 'pip-bl';
    case 'pip-bottom-right':
      return 'pip-br';
    case 'half-left':
      return 'split-left';
    case 'half-right':
      return 'split-right';
    case 'sidebar':
      return 'custom';
    case 'lower-third':
      return 'lower-third';
    case 'custom':
      return 'custom';
    case 'full':
    default:
      return 'full';
  }
}

function toEarlierTransition(type: TransitionType): string {
  if (type === 'wipeV') return 'verticalWipe';
  if (type === 'slideV') return 'verticalSlide';
  return type;
}

function toEarlierVirtualBackground(background: ChromaSettings['background']): string {
  switch (background) {
    case 'virtual':
      return 'gradient';
    case 'studio':
      return 'studio';
    case 'skyline':
      return 'sky';
    case 'transparent':
    default:
      return 'none';
  }
}

function toEarlierTitle(title: TitleData): Record<string, unknown> {
  let heading = title.heading ?? '';
  let subheading = title.subheading ?? '';
  if (title.kind === 'ticker') {
    heading = title.heading || title.text || '';
    subheading = title.subheading || title.kicker || '';
  } else if (title.kind === 'score') {
    // The earlier build shows subheading || heading under the score, so the period/clock tag goes in heading
    // only when there is no label of its own. Extra fields below keep the round trip exact.
    const tag = [title.period, title.clock].filter(Boolean).join(' · ');
    subheading = title.subheading ?? '';
    heading = title.heading || (subheading ? '' : tag);
  } else if (title.kind === 'ident') {
    heading = title.heading ?? '';
    subheading = title.subheading || title.kicker || '';
  } else {
    heading = title.heading ?? '';
    subheading = title.subheading ?? '';
  }
  const out: Record<string, unknown> = {
    kind: title.kind,
    style: title.style,
    heading: heading.slice(0, 160),
    subheading: subheading.slice(0, 160),
    home: (title.home ?? '').slice(0, 12),
    away: (title.away ?? '').slice(0, 12),
    homeScore: title.homeScore ?? 0,
    awayScore: title.awayScore ?? 0,
    accent: title.accent,
  };
  // Extra fields stay in the file for this version. Earlier builds ignore them.
  if (title.kicker !== undefined) out.kicker = title.kicker;
  if (title.text !== undefined) out.text = title.text;
  if (title.period !== undefined) out.period = title.period;
  if (title.clock !== undefined) out.clock = title.clock;
  return out;
}

function toEarlierLayer(layer: SceneLayer, sceneId: string, index: number): Record<string, unknown> {
  const box = layer.box ?? presetBox(layer.preset);
  return {
    id: `${sceneId}-layer-${index + 1}`,
    inputId: layer.inputId,
    preset: toEarlierPreset(layer.preset),
    x: box.x,
    y: box.y,
    width: box.w,
    height: box.h,
    opacity: layer.opacity ?? 1,
  };
}

function toEarlierInput(input: InputDef, now: number): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: input.id,
    name: input.name,
    type: input.type,
    volume: input.volume,
    muted: input.muted,
    solo: Boolean(input.solo),
    hasAudio: input.hasAudio,
    createdAt: now,
  };
  if (input.demoKind) out.demoKind = input.demoKind;
  if (input.color) out.color = input.color;
  if (input.assetId) out.assetId = input.assetId;
  if (input.fileName) out.fileName = input.fileName;
  if (input.type === 'scene') out.sceneId = input.id;
  if (input.overlayPreset) out.overlayPreset = input.overlayPreset;
  if (input.title) out.title = toEarlierTitle(input.title);
  if (input.chroma) {
    out.chroma = {
      enabled: input.chroma.enabled,
      color: input.chroma.color,
      tolerance: input.chroma.tolerance,
      spill: input.chroma.spill,
      background: input.chroma.background,
      virtualBackground: toEarlierVirtualBackground(input.chroma.background),
    };
  }
  if (input.effects) out.effects = { ...input.effects };
  if (input.audio) out.audio = cloneChannelAudio(input.audio);
  if (typeof input.kenBurns === 'boolean') out.kenBurns = input.kenBurns;
  if (input.sceneLayers) {
    out.sceneLayers = input.sceneLayers.map((layer) => ({ ...layer, ...(layer.box ? { box: { ...layer.box } } : {}) }));
  }
  if (input.type === 'video') {
    out.loop = input.loop !== false;
    out.playbackRate = clamp(input.playbackRate ?? 1, 0.25, 2);
    if (input.restartOnTake) out.restartOnTake = true;
  }
  return out;
}

/**
 * Builds the shared `lumacast` v1 interchange file. The earlier build on main reads this shape,
 * and this version keeps its extra fields alongside the fields that build understands.
 */
function toInterchangeProject(project: Project): Record<string, unknown> {
  const clean = cleanProjectForSave(project);
  const now = Date.now();
  const inputs = clean.inputs.map((input) => toEarlierInput(input, now));
  const scenes = clean.inputs
    .filter((input) => input.type === 'scene')
    .map((input) => ({
      id: input.id,
      name: input.name,
      createdAt: now,
      layers: (input.sceneLayers ?? []).map((layer, index) => toEarlierLayer(layer, input.id, index)),
    }));
  return {
    id: uid('project'),
    name: clean.name,
    inputs,
    scenes,
    overlays: clean.overlays.map((id, index) => ({
      id: `overlay-${index + 1}`,
      inputId: id,
      active: Boolean(id && clean.overlayActive[index]),
    })),
    previewId: clean.previewId,
    programId: clean.programId,
    settings: {
      width: clean.settings.width,
      height: clean.settings.height,
      fps: clean.settings.fps,
      transitionMs: clean.settings.transitionDurationMs,
      masterVolume: clean.settings.masterVolume,
      autoFollow: clean.settings.autoFollow,
      ...(clean.settings.audioBuses ? { audioBuses: { ...clean.settings.audioBuses } } : {}),
      ...(clean.settings.output2 ? { output2: { ...clean.settings.output2 } } : {}),
      ...(clean.settings.masterLimiter ? { masterLimiter: { ...clean.settings.masterLimiter } } : {}),
      ...(clean.settings.encoding ? { encoding: { ...clean.settings.encoding } } : {}),
    },
    // Fields below are kept for lossless round trips in this version. Earlier builds ignore them.
    transitionType: toEarlierTransition(clean.transitionType),
    transitionDurationMs: clean.settings.transitionDurationMs,
    ...(clean.creator ? { creator: clean.creator } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/** Serializes a project to the `.lumacast.json` interchange format. */
export function serializeProject(project: Project): string {
  const file = { format: 'lumacast', version: 1, project: toInterchangeProject(project) };
  return JSON.stringify(file, null, 2);
}

function parseProjectObject(raw: Record<string, unknown>): Project {
  const rawInputs = Array.isArray(raw.inputs) ? raw.inputs : [];
  const seen = new Set<string>();
  const inputs: InputDef[] = [];
  for (const entry of rawInputs) {
    const input = normalizeInput(entry);
    if (!input) continue;
    if (seen.has(input.id)) input.id = uid(input.type);
    seen.add(input.id);
    inputs.push(input);
  }

  // The earlier build keeps scenes in a separate list. This version stores scene layers on the scene input.
  if (Array.isArray(raw.scenes)) {
    for (const entry of raw.scenes) {
      if (!isRecord(entry)) continue;
      const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : uid('scene');
      const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.slice(0, 80) : 'Scene';
      const layers = normalizeSceneLayers(entry.layers);
      const index = inputs.findIndex((input) => input.id === id);
      if (index >= 0) {
        inputs[index] = {
          ...inputs[index],
          type: 'scene',
          name: inputs[index].name === 'Untitled input' ? name : inputs[index].name,
          sceneLayers: layers,
        };
      } else {
        inputs.push({ id, type: 'scene', name, hasAudio: false, volume: 1, muted: false, sceneLayers: layers });
      }
    }
  }

  if (inputs.length === 0) throw new Error('This project does not contain any usable inputs.');

  const rawTransition =
    raw.transitionType === 'verticalWipe' ? 'wipeV' : raw.transitionType === 'verticalSlide' ? 'slideV' : raw.transitionType;
  const transitionType =
    typeof rawTransition === 'string' && rawTransition in TRANSITION_LABELS
      ? (rawTransition as TransitionType)
      : 'fade';

  let overlays: (string | null)[] = [];
  let overlayActive: boolean[] = [];
  if (Array.isArray(raw.overlays) && raw.overlays.some(isRecord)) {
    // Earlier build: array of { id, inputId, active }.
    const slots = raw.overlays.filter(isRecord).slice(0, 4);
    overlays = slots.map((slot) => (typeof slot.inputId === 'string' ? slot.inputId : null));
    overlayActive = slots.map((slot) => Boolean(slot.active) && typeof slot.inputId === 'string');
  } else {
    if (Array.isArray(raw.overlays)) overlays = raw.overlays.map((id) => (typeof id === 'string' ? id : null));
    if (Array.isArray(raw.overlayActive)) overlayActive = raw.overlayActive.map(Boolean);
  }

  const project: Project = {
    version: 1,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 80) : 'Untitled Production',
    settings: normalizeSettings(raw.settings),
    inputs,
    previewId: typeof raw.previewId === 'string' ? raw.previewId : null,
    programId: typeof raw.programId === 'string' ? raw.programId : null,
    overlays,
    overlayActive,
    transitionType,
    ...(isRecord(raw.creator) ? { creator: normalizeCreatorState(raw.creator, inputs) } : {}),
  };
  return cleanProjectReferences(project);
}

/**
 * Reads project files from:
 *  - this version and the earlier build on main (`{ format: 'lumacast', version: 1, project }`)
 *  - the first build of this branch (raw project JSON)
 */
export function parseProjectFile(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!isRecord(raw)) throw new Error('This project file is empty or malformed.');
  if (raw.format === 'lumacast') {
    if (raw.version !== 1) throw new Error('This LumaCast project version is not supported.');
    if (!isRecord(raw.project)) throw new Error('This LumaCast project file is missing its project data.');
    return parseProjectObject(raw.project);
  }
  if (Array.isArray(raw.inputs)) {
    return parseProjectObject(raw);
  }
  throw new Error('This file is not a LumaCast project.');
}
