import { LAYER_PRESETS, TRANSITION_LABELS } from './constants';
import { clamp, uid } from './utils';
import { makeDefaultTitle } from '../state/seed';
import type {
  ChromaSettings,
  DemoKind,
  EffectsSettings,
  InputDef,
  InputType,
  LayerPreset,
  Project,
  ProjectSettings,
  SceneLayer,
  TitleData,
  TitleKind,
  TransitionType,
} from '../types';

const INPUT_TYPES: InputType[] = ['camera', 'screen', 'video', 'image', 'audio', 'color', 'title', 'scene', 'replay', 'demo'];
const TITLE_KINDS: TitleKind[] = ['lower', 'score', 'ticker', 'ident'];
const DEMO_KINDS: DemoKind[] = ['wide', 'skyline', 'guest', 'bars', 'countdown', 'pad'];
const LIVE_ONLY_TYPES: InputType[] = ['camera', 'screen', 'replay'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePreset(value: unknown, fallback: LayerPreset = 'full'): LayerPreset {
  return typeof value === 'string' && value in LAYER_PRESETS ? (value as LayerPreset) : fallback;
}

function normalizeSettings(raw: unknown): ProjectSettings {
  const s = isRecord(raw) ? raw : {};
  const width = clamp(Number(s.width) || 1280, 640, 3840);
  const height = clamp(Number(s.height) || 720, 360, 2160);
  return {
    width: Math.round(width / 2) * 2,
    height: Math.round(height / 2) * 2,
    fps: clamp(Math.round(Number(s.fps) || 30), 24, 60),
    transitionDurationMs: clamp(Math.round(Number(s.transitionDurationMs) || 700), 100, 4000),
    masterVolume: clamp(typeof s.masterVolume === 'number' ? s.masterVolume : 0.82),
    autoFollow: Boolean(s.autoFollow),
  };
}

function normalizeTitle(raw: unknown, type: InputType): TitleData | undefined {
  if (type !== 'title') return undefined;
  const r = isRecord(raw) ? raw : {};
  const kind = TITLE_KINDS.includes(r.kind as TitleKind) ? (r.kind as TitleKind) : 'lower';
  const base = makeDefaultTitle(kind);
  const style = r.style === 'bold' || r.style === 'minimal' || r.style === 'glass' ? r.style : base.style;
  return {
    ...base,
    ...(isRecord(raw) ? (raw as Partial<TitleData>) : {}),
    kind,
    style,
    accent: typeof r.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(r.accent) ? r.accent : base.accent,
    homeScore: Number.isFinite(Number(r.homeScore)) ? Math.max(0, Math.round(Number(r.homeScore))) : base.homeScore,
    awayScore: Number.isFinite(Number(r.awayScore)) ? Math.max(0, Math.round(Number(r.awayScore))) : base.awayScore,
  };
}

function normalizeChroma(raw: unknown): ChromaSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const bg = raw.background;
  return {
    enabled: Boolean(raw.enabled),
    color: typeof raw.color === 'string' ? raw.color : '#00b140',
    tolerance: clamp(Number(raw.tolerance) || 0.34, 0.02, 1),
    spill: clamp(typeof raw.spill === 'number' ? raw.spill : 0.45, 0, 1),
    background: bg === 'virtual' || bg === 'studio' || bg === 'skyline' ? bg : 'transparent',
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

function normalizeSceneLayers(raw: unknown): SceneLayer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .map((layer) => ({
      inputId: typeof layer.inputId === 'string' ? layer.inputId : '',
      preset: normalizePreset(layer.preset, 'full'),
      opacity: clamp(typeof layer.opacity === 'number' ? layer.opacity : 1),
    }))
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
  const title = normalizeTitle(raw.title, type);
  if (title) input.title = title;
  const chroma = normalizeChroma(raw.chroma);
  if (chroma) input.chroma = chroma;
  const effects = normalizeEffects(raw.effects);
  if (effects) input.effects = effects;
  if (type === 'scene') input.sceneLayers = normalizeSceneLayers(raw.sceneLayers);
  if (LIVE_ONLY_TYPES.includes(type) || type === 'camera' || type === 'screen') {
    input.loading = false;
    input.loadError = type !== 'scene';
  }
  if (type === 'audio' && demoKind === 'pad') input.hasAudio = true;
  return input;
}

export function cleanProjectReferences(project: Project): Project {
  const valid = new Set(project.inputs.map((i) => i.id));
  const visual = (id: string | null): string | null => (id && valid.has(id) ? id : null);
  const fallbackVisual = (exclude?: string | null): string | null =>
    project.inputs.find((i) => i.id !== exclude && i.type !== 'title' && i.type !== 'audio' && i.type !== 'replay')?.id ??
    project.inputs.find((i) => i.id !== exclude && i.type !== 'audio')?.id ??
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

  return {
    ...project,
    version: 1,
    inputs,
    programId,
    previewId,
    overlays: overlays.slice(0, 4),
    overlayActive: overlayActive.slice(0, 4),
  };
}

/** Removes runtime-only fields and unsavable live sources before writing a project file. */
export function serializeProject(project: Project): Project {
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
    if (input.sceneLayers) copy.sceneLayers = input.sceneLayers.map((layer) => ({ ...layer }));
    inputs.push(copy);
  }
  return cleanProjectReferences({ ...project, inputs });
}

export function parseProjectFile(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!isRecord(raw)) throw new Error('This project file is empty or malformed.');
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
  if (inputs.length === 0) throw new Error('This project does not contain any usable inputs.');

  const transitionType =
    typeof raw.transitionType === 'string' && raw.transitionType in TRANSITION_LABELS
      ? (raw.transitionType as TransitionType)
      : 'fade';
  const overlays = Array.isArray(raw.overlays)
    ? raw.overlays.map((id) => (typeof id === 'string' ? id : null))
    : [null, null, null, null];
  const overlayActive = Array.isArray(raw.overlayActive) ? raw.overlayActive.map(Boolean) : [false, false, false, false];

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
  };
  return cleanProjectReferences(project);
}
