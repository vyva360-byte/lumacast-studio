import { LAYER_PRESETS, TRANSITION_LABELS } from '../constants';
import type { InputDef, LayerDef, Project, ProjectFile, TitleData, TransitionType } from '../types';
import { clamp, uid } from './utils';
import { makeDefaultTitle } from '../state/seed';

const INPUT_TYPES: InputDef['type'][] = ['camera', 'screen', 'video', 'image', 'audio', 'color', 'title', 'scene', 'replay', 'demo'];
const TITLE_KINDS: TitleData['kind'][] = ['lower', 'score', 'ticker', 'ident'];
const LIVE_ONLY: InputDef['type'][] = ['camera', 'screen', 'replay'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTransition(raw: unknown, fallback: TransitionType = 'fade'): TransitionType {
  return typeof raw === 'string' && raw in TRANSITION_LABELS ? (raw as TransitionType) : fallback;
}

function normalizeTitle(raw: unknown, fallback: TitleData): TitleData {
  const value = isRecord(raw) ? raw : {};
  const kind = TITLE_KINDS.includes(value.kind as TitleData['kind']) ? (value.kind as TitleData['kind']) : fallback.kind;
  const style = ['bold', 'minimal', 'glass'].includes(String(value.style)) ? (value.style as TitleData['style']) : 'bold';
  return {
    ...fallback,
    kind,
    style,
    heading: typeof value.heading === 'string' ? value.heading.slice(0, 160) : fallback.heading,
    subheading: typeof value.subheading === 'string' ? value.subheading.slice(0, 160) : fallback.subheading,
    home: typeof value.home === 'string' ? value.home.slice(0, 12) : fallback.home,
    away: typeof value.away === 'string' ? value.away.slice(0, 12) : fallback.away,
    homeScore: Number.isFinite(value.homeScore) ? clamp(Number(value.homeScore), 0, 99) : fallback.homeScore,
    awayScore: Number.isFinite(value.awayScore) ? clamp(Number(value.awayScore), 0, 99) : fallback.awayScore,
    accent: typeof value.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.accent) ? value.accent : fallback.accent,
  };
}

function normalizeChroma(raw: unknown): InputDef['chroma'] {
  if (!isRecord(raw)) return undefined;
  const color = typeof raw.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.color) ? raw.color : '#00b140';
  return {
    enabled: Boolean(raw.enabled),
    color,
    tolerance: Number.isFinite(raw.tolerance) ? clamp(Number(raw.tolerance), 0.02, 1) : 0.34,
    spill: Number.isFinite(raw.spill) ? clamp(Number(raw.spill), 0, 1) : 0.45,
    virtualBackground: ['none', 'sky', 'studio', 'gradient'].includes(String(raw.virtualBackground))
      ? raw.virtualBackground as 'none' | 'sky' | 'studio' | 'gradient'
      : 'none',
  };
}

function normalizeInput(raw: unknown, fallback: InputDef): InputDef {
  const value = isRecord(raw) ? raw : {};
  const type = INPUT_TYPES.includes(value.type as InputDef['type']) ? value.type as InputDef['type'] : fallback.type;
  const input: InputDef = {
    ...fallback,
    id: typeof value.id === 'string' && value.id.trim() ? value.id : fallback.id,
    name: typeof value.name === 'string' && value.name.trim() ? value.name.slice(0, 80) : fallback.name,
    type,
    volume: Number.isFinite(value.volume) ? clamp(Number(value.volume), 0, 1) : fallback.volume,
    muted: Boolean(value.muted),
    solo: Boolean(value.solo),
    hasAudio: Boolean(value.hasAudio),
    assetId: typeof value.assetId === 'string' ? value.assetId : undefined,
    fileName: typeof value.fileName === 'string' ? value.fileName.slice(0, 240) : undefined,
    mime: typeof value.mime === 'string' ? value.mime.slice(0, 100) : undefined,
    loop: value.loop === undefined ? fallback.loop : Boolean(value.loop),
    playbackRate: Number.isFinite(value.playbackRate) ? clamp(Number(value.playbackRate), 0.25, 2) : fallback.playbackRate,
    createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : fallback.createdAt,
  };
  if (type === 'color') input.color = typeof value.color === 'string' ? value.color : fallback.color ?? '#112233';
  if (input.type === 'demo') input.demoKind = typeof value.demoKind === 'string' ? value.demoKind as InputDef['demoKind'] : fallback.demoKind;
  if (type === 'title') input.title = normalizeTitle(value.title, fallback.title ?? makeDefaultTitle());
  if (type === 'scene') input.sceneId = typeof value.sceneId === 'string' ? value.sceneId : fallback.sceneId;
  input.chroma = normalizeChroma(value.chroma);
  return input;
}

export function normalizeProject(raw: unknown): Project {
  if (!isRecord(raw)) throw new Error('Project file is not an object');
  const settings = isRecord(raw.settings) ? raw.settings : {};
  const rawInputs = Array.isArray(raw.inputs) ? raw.inputs : [];
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const rawOverlays = Array.isArray(raw.overlays) ? raw.overlays : [];
  const width = clamp(Number(settings.width) || 1280, 640, 3840);
  const height = clamp(Number(settings.height) || 720, 360, 2160);
  const fps = [24, 25, 30, 50, 60].includes(Number(settings.fps)) ? Number(settings.fps) : 30;
  const fallback: InputDef = {
    id: 'fallback', name: 'Untitled', type: 'color', color: '#112233',
    volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: Date.now(),
  };
  const scenes: Project['scenes'] = rawScenes.map((rawScene, sceneIndex) => {
    const value = isRecord(rawScene) ? rawScene : {};
    const layers = (Array.isArray(value.layers) ? value.layers : []).map((rawLayer, layerIndex) => {
      const layer = isRecord(rawLayer) ? rawLayer : {};
      const preset = typeof layer.preset === 'string' && (layer.preset === 'custom' || layer.preset in LAYER_PRESETS)
        ? layer.preset as LayerDef['preset']
        : 'full';
      const box = preset === 'custom' ? LAYER_PRESETS.full : LAYER_PRESETS[preset as keyof typeof LAYER_PRESETS];
      return {
        id: typeof layer.id === 'string' ? layer.id : uid(`layer-${sceneIndex}-${layerIndex}`),
        inputId: typeof layer.inputId === 'string' ? layer.inputId : '',
        preset,
        x: Number.isFinite(layer.x) ? clamp(Number(layer.x), -1, 2) : box.x,
        y: Number.isFinite(layer.y) ? clamp(Number(layer.y), -1, 2) : box.y,
        width: Number.isFinite(layer.width) ? clamp(Number(layer.width), 0, 2) : box.width,
        height: Number.isFinite(layer.height) ? clamp(Number(layer.height), 0, 2) : box.height,
        opacity: Number.isFinite(layer.opacity) ? clamp(Number(layer.opacity), 0, 1) : 1,
      } as LayerDef;
    }).filter((layer) => layer.inputId);
    return {
      id: typeof value.id === 'string' ? value.id : uid('scene'),
      name: typeof value.name === 'string' ? value.name.slice(0, 80) : `Scene ${sceneIndex + 1}`,
      layers,
      createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : Date.now(),
    };
  });
  const inputs = rawInputs.map((input, index) => normalizeInput(input, { ...fallback, id: `input-${index}` }));
  for (const scene of scenes) {
    const sceneInput: InputDef = {
      id: scene.id,
      name: scene.name,
      type: 'scene',
      sceneId: scene.id,
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: scene.createdAt,
    };
    const index = inputs.findIndex((input) => input.id === scene.id);
    if (index >= 0) inputs[index] = { ...inputs[index], ...sceneInput };
    else inputs.push(sceneInput);
  }
  const firstId = inputs[0]?.id ?? '';
  const programId = typeof raw.programId === 'string' && inputs.some((input) => input.id === raw.programId) ? raw.programId : firstId;
  const previewId = typeof raw.previewId === 'string' && inputs.some((input) => input.id === raw.previewId) ? raw.previewId : programId;
  return {
    id: typeof raw.id === 'string' ? raw.id : uid('project'),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 100) : 'Untitled Show',
    inputs,
    scenes,
    overlays: Array.from({ length: 4 }, (_, index) => {
      const overlay = isRecord(rawOverlays[index]) ? rawOverlays[index] : {};
      const inputId = typeof overlay.inputId === 'string' && inputs.some((input) => input.id === overlay.inputId) ? overlay.inputId : null;
      return {
        id: typeof overlay.id === 'string' ? overlay.id : `overlay-${index + 1}`,
        inputId,
        active: Boolean(overlay.active && inputId),
      };
    }),
    previewId,
    programId,
    settings: {
      width,
      height,
      fps,
      transitionMs: clamp(Number(settings.transitionMs) || 700, 100, 4000),
      masterVolume: Number.isFinite(settings.masterVolume) ? clamp(Number(settings.masterVolume), 0, 1) : 0.82,
      autoFollow: settings.autoFollow === undefined ? true : Boolean(settings.autoFollow),
    },
    createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : Date.now(),
  };
}

export function serializeProject(project: Project): string {
  const file: ProjectFile = { format: 'lumacast', version: 1, project };
  return JSON.stringify(file, null, 2);
}

export function parseProject(raw: string): Project {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Invalid JSON: this is not a valid LumaCast project file'); }
  if (!isRecord(parsed) || parsed.format !== 'lumacast' || parsed.version !== 1 || !isRecord(parsed.project)) {
    throw new Error('Unsupported LumaCast project format');
  }
  return normalizeProject(parsed.project);
}

export function projectWithoutLiveInputs(project: Project): Project {
  const liveIds = new Set(project.inputs.filter((input) => LIVE_ONLY.includes(input.type)).map((input) => input.id));
  const inputs = project.inputs.filter((input) => !liveIds.has(input.id));
  const ids = new Set(inputs.map((input) => input.id));
  return {
    ...project,
    inputs,
    scenes: project.scenes.map((scene) => ({
      ...scene,
      layers: scene.layers.filter((layer) => ids.has(layer.inputId)),
    })),
    overlays: project.overlays.map((slot) => ({
      ...slot,
      inputId: slot.inputId && ids.has(slot.inputId) ? slot.inputId : null,
      active: Boolean(slot.active && slot.inputId && ids.has(slot.inputId)),
    })),
    programId: ids.has(project.programId) ? project.programId : inputs[0]?.id ?? '',
    previewId: ids.has(project.previewId) ? project.previewId : inputs[0]?.id ?? '',
  };
}

export { normalizeTransition };