export type TransitionType =
  | 'cut'
  | 'fade'
  | 'zoom'
  | 'wipe'
  | 'wipeV'
  | 'slide'
  | 'slideV'
  | 'fly'
  | 'crosszoom'
  | 'flyrotate'
  | 'cube'
  | 'cubezoom'
  | 'merge';

export type InputType =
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

export type DemoKind = 'wide' | 'skyline' | 'guest' | 'virtual' | 'bars' | 'countdown' | 'pad';

export type TitleKind = 'lower' | 'score' | 'ticker' | 'ident';

export type LayerPreset =
  | 'full'
  | 'pip'
  | 'pip-left'
  | 'pip-bottom-left'
  | 'pip-bottom-right'
  | 'half-left'
  | 'half-right'
  | 'sidebar'
  | 'lower-third'
  | 'custom';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TitleData {
  kind: TitleKind;
  accent: string;
  style: 'bold' | 'minimal' | 'glass';
  kicker?: string;
  heading?: string;
  subheading?: string;
  home?: string;
  away?: string;
  homeScore?: number;
  awayScore?: number;
  period?: string;
  clock?: string;
  text?: string;
}

export interface ChromaSettings {
  enabled: boolean;
  color: string;
  tolerance: number;
  spill: number;
  background: 'transparent' | 'virtual' | 'studio' | 'skyline';
}

export interface EffectsSettings {
  brightness: number;
  contrast: number;
  saturation: number;
}

export interface SceneLayer {
  inputId: string;
  preset: LayerPreset;
  opacity: number;
  /** Exact placement used when preset is `custom` (also accepts layouts imported from earlier builds). */
  box?: Box;
}

export interface InputDef {
  id: string;
  type: InputType;
  name: string;
  demoKind?: DemoKind;
  color?: string;
  assetId?: string;
  fileName?: string;
  loading?: boolean;
  loadError?: boolean;
  hasAudio: boolean;
  volume: number;
  muted: boolean;
  solo?: boolean;
  effects?: EffectsSettings;
  chroma?: ChromaSettings;
  overlayPreset?: LayerPreset;
  title?: TitleData;
  sceneLayers?: SceneLayer[];
  replayClipId?: string;
  replaySpeed?: number;
  replayNonce?: number;
  kenBurns?: boolean;
  /** Video files only. Defaults to true. */
  loop?: boolean;
  /** Video files only. 0.25 to 2. Defaults to 1. */
  playbackRate?: number;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  transitionDurationMs: number;
  masterVolume: number;
  autoFollow: boolean;
}

export interface Project {
  version: 1;
  name: string;
  settings: ProjectSettings;
  inputs: InputDef[];
  previewId: string | null;
  programId: string | null;
  overlays: (string | null)[];
  overlayActive: boolean[];
  transitionType: TransitionType;
}

export type RightTab = 'audio' | 'control' | 'replay';
export type DeckFilter = 'all' | 'live' | 'media' | 'graphics' | 'scenes';

export type ModalName =
  | 'add-input'
  | 'scene-builder'
  | 'settings'
  | 'shortcuts'
  | 'stream'
  | 'recordings'
  | null;

export interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error' | 'warn';
}

export interface RecordingClip {
  id: string;
  name: string;
  url: string;
  blob: Blob;
  size: number;
  duration: number;
  createdAt: number;
  mime: string;
}

export interface ReplayClipMeta {
  id: string;
  name: string;
  duration: number;
  createdAt: number;
  speed: number;
}

export interface ReplayFrame {
  t: number;
  blob: Blob;
}

export interface ReplayClip extends ReplayClipMeta {
  frames: ReplayFrame[];
  width: number;
  height: number;
}

export interface RecordState {
  status: 'idle' | 'recording';
  startedAt: number | null;
}

export interface StreamState {
  status: 'offline' | 'connecting' | 'live' | 'error';
  startedAt: number | null;
  error: string | null;
  bitrateKbps: number | null;
}

export interface ReplayUiState {
  armed: boolean;
  markIn: number | null;
  markOut: number | null;
  clips: ReplayClipMeta[];
}

export interface ContextMenuState {
  x: number;
  y: number;
  inputId: string;
}

export interface StudioState {
  project: Project;
  selectedId: string | null;
  rightTab: RightTab;
  deckFilter: DeckFilter;
  deckQuery: string;
  modal: ModalName;
  contextMenu: ContextMenuState | null;
  cleanOutput: boolean;
  ftb: boolean;
  record: RecordState;
  stream: StreamState;
  recordings: RecordingClip[];
  toasts: Toast[];
  replay: ReplayUiState;
}
