export type InputKind =
  | 'camera'
  | 'screen'
  | 'video'
  | 'image'
  | 'audio'
  | 'color'
  | 'title'
  | 'scene'
  | 'replay'
  | 'demo';

export type TransitionType =
  | 'cut'
  | 'fade'
  | 'zoom'
  | 'wipe'
  | 'slide'
  | 'fly'
  | 'crosszoom'
  | 'flyrotate'
  | 'cube'
  | 'cubezoom'
  | 'verticalWipe'
  | 'verticalSlide'
  | 'merge';

export type DemoKind = 'wide' | 'skyline' | 'guest' | 'bars' | 'countdown' | 'virtual';
export type TitleKind = 'lower' | 'score' | 'ticker' | 'ident';
export type TitleStyle = 'bold' | 'minimal' | 'glass';
export type LayerPreset =
  | 'full'
  | 'pip-br'
  | 'pip-bl'
  | 'pip-tr'
  | 'pip-tl'
  | 'split-left'
  | 'split-right'
  | 'lower-third'
  | 'custom';

export interface ChromaSettings {
  enabled: boolean;
  color: string;
  tolerance: number;
  spill: number;
  virtualBackground: 'none' | 'sky' | 'studio' | 'gradient';
}

export interface TitleData {
  kind: TitleKind;
  style: TitleStyle;
  heading: string;
  subheading: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  accent: string;
}

export interface InputDef {
  id: string;
  name: string;
  type: InputKind;
  color?: string;
  volume: number;
  muted: boolean;
  solo: boolean;
  hasAudio: boolean;
  assetId?: string;
  fileName?: string;
  mime?: string;
  demoKind?: DemoKind;
  sceneId?: string;
  title?: TitleData;
  chroma?: ChromaSettings;
  loop?: boolean;
  playbackRate?: number;
  createdAt: number;
}

export interface LayerDef {
  id: string;
  inputId: string;
  preset: LayerPreset;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
}

export interface SceneDef {
  id: string;
  name: string;
  layers: LayerDef[];
  createdAt: number;
}

export interface OverlaySlot {
  id: string;
  inputId: string | null;
  active: boolean;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  transitionMs: number;
  masterVolume: number;
  autoFollow: boolean;
}

export interface Project {
  id: string;
  name: string;
  inputs: InputDef[];
  scenes: SceneDef[];
  overlays: OverlaySlot[];
  previewId: string;
  programId: string;
  settings: ProjectSettings;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectFile {
  format: 'lumacast';
  version: 1;
  project: Project;
}

export interface ReplayClip {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  blob: Blob;
  url?: string;
  frameIds?: string[];
}

export interface TransitionState {
  id: string;
  fromId: string;
  toId: string;
  type: TransitionType;
  manual: boolean;
  start: number;
  duration: number;
  progress: number;
  settle?: { to: string };
}

export interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warn' | 'error';
  createdAt: number;
}

export interface StreamState {
  status: 'idle' | 'connecting' | 'onair' | 'error';
  startedAt: number | null;
  error: string | null;
  bitrateKbps: number;
}

export const TRANSITION_TYPES: TransitionType[] = [
  'cut',
  'fade',
  'zoom',
  'wipe',
  'slide',
  'fly',
  'crosszoom',
  'flyrotate',
  'cube',
  'cubezoom',
  'verticalWipe',
  'verticalSlide',
  'merge',
];

export const TRANSITION_LABELS: Record<TransitionType, string> = {
  cut: 'Cut',
  fade: 'Fade',
  zoom: 'Zoom',
  wipe: 'Wipe',
  slide: 'Slide',
  fly: 'Fly',
  crosszoom: 'CrossZoom',
  flyrotate: 'FlyRotate',
  cube: 'Cube',
  cubezoom: 'CubeZoom',
  verticalWipe: 'Vertical Wipe',
  verticalSlide: 'Vertical Slide',
  merge: 'Merge',
};

export const LAYER_PRESETS: Record<Exclude<LayerPreset, 'custom'>, { x: number; y: number; width: number; height: number }> = {
  full: { x: 0, y: 0, width: 1, height: 1 },
  'pip-br': { x: 0.66, y: 0.64, width: 0.31, height: 0.31 },
  'pip-bl': { x: 0.03, y: 0.64, width: 0.31, height: 0.31 },
  'pip-tr': { x: 0.66, y: 0.04, width: 0.31, height: 0.31 },
  'pip-tl': { x: 0.03, y: 0.04, width: 0.31, height: 0.31 },
  'split-left': { x: 0, y: 0, width: 0.5, height: 1 },
  'split-right': { x: 0.5, y: 0, width: 0.5, height: 1 },
  'lower-third': { x: 0.06, y: 0.68, width: 0.62, height: 0.22 },
};

export function isScene(input: InputDef): boolean {
  return input.type === 'scene';
}

export function isLiveOnly(type: InputKind): boolean {
  return type === 'camera' || type === 'screen' || type === 'replay';
}