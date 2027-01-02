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
  | 'mic'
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

export type HeadphoneCue = 'master' | 'a' | 'b';

export interface ChannelEq {
  /** Low, mid and high band gain in dB. Range -15 to +15. */
  low: number;
  mid: number;
  high: number;
}

export interface ChannelCompressor {
  enabled: boolean;
  /** Threshold in dB. Range -60 to 0. */
  threshold: number;
  /** Compression ratio. Range 1 to 20. */
  ratio: number;
}

export interface ChannelGate {
  enabled: boolean;
  /** Level that opens the gate, in dB. Range -70 to 0. */
  threshold: number;
  /** Time for the gate to fade closed, in milliseconds. Range 20 to 1000. */
  releaseMs: number;
}

export interface ChannelRouting {
  master: boolean;
  a: boolean;
  b: boolean;
}

export interface ChannelAudio {
  /** Input gain trim in dB. Range -24 to +24. */
  gainDb: number;
  eq: ChannelEq;
  compressor: ChannelCompressor;
  gate: ChannelGate;
  routing: ChannelRouting;
}

export interface AudioBusSettings {
  aVolume: number;
  bVolume: number;
  headphoneVolume: number;
  headphoneCue: HeadphoneCue;
}

export interface Output2Settings {
  source: 'program' | 'preview' | 'input';
  inputId?: string | null;
}

export interface MasterLimiterSettings {
  enabled: boolean;
  /** Limiter threshold in dB. Range -36 to 0. */
  threshold: number;
}

export interface EncodingSettings {
  /** Recording video bitrate in kbps. Range 2000 to 20000. */
  recordBitrateKbps: number;
  /** WHIP video bitrate cap in kbps. 0 means no cap. */
  streamMaxBitrateKbps: number;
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
  /** Video files only. Start from the beginning when the clip goes on Program. */
  restartOnTake?: boolean;
  /** Optional channel processing, bus sends and gain trim. Missing means defaults. */
  audio?: ChannelAudio;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  transitionDurationMs: number;
  masterVolume: number;
  autoFollow: boolean;
  /** Optional A/B bus and headphone cue settings. Missing means defaults. */
  audioBuses?: AudioBusSettings;
  /** Optional source for the extra Output 2 window. Missing means Program. */
  output2?: Output2Settings;
  /** Optional limiter on Master before Record, Stream and the Master headphone cue. */
  masterLimiter?: MasterLimiterSettings;
  /** Optional recording and stream video bitrate settings. */
  encoding?: EncodingSettings;
}

export interface TimelineClip {
  id: string;
  inputId: string;
  /** Timeline position in seconds. */
  start: number;
  /** Visible duration in seconds. */
  duration: number;
  /** Source offset in seconds (trim-in point). */
  offset: number;
  /** 0..1 gain applied to the clip's embedded audio, in addition to input gain. */
  gain: number;
}

export interface CaptionCue {
  id: string;
  /** Cue start in seconds on the creator timeline. */
  start: number;
  /** Cue end in seconds on the creator timeline. */
  end: number;
  /** Source-language text. */
  text: string;
  /** BCP-47 source language tag. */
  lang: string;
  /** Additional language tag → translated text. */
  translations?: Record<string, string>;
}

export type CaptionIssueCode =
  | 'empty-text'
  | 'invalid-language'
  | 'invalid-time'
  | 'overlap'
  | 'outside-timeline'
  | 'too-fast'
  | 'duplicate-id'
  | 'missing-translation';

export interface CaptionIssue {
  cueId: string;
  code: CaptionIssueCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface CaptionQa {
  cues: number;
  languages: string[];
  duration: number;
  coverage: number;
  issues: CaptionIssue[];
  errors: number;
  warnings: number;
}

export interface CreatorState {
  timeline: TimelineClip[];
  captions: CaptionCue[];
  /** Languages that must pass QA before export. */
  captionLanguages: string[];
  activeCaptionLanguage: string;
  recoveryEnabled: boolean;
}

export type ExportProvenance = 'complete' | 'recovered-interrupted';

export interface ExportReceipt {
  id: string;
  format: 'lumacast-export-receipt';
  version: 1;
  projectId: string;
  projectName: string;
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
  /** Requested timeline duration; real-time capture can differ slightly. */
  expectedDurationSeconds?: number;
  /** Absolute measured-versus-requested duration difference, when known. */
  driftSeconds?: number;
  wallClockSeconds: number;
  width: number;
  height: number;
  fps: number;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  clipCount: number;
  captionCueCount: number;
  captionLanguages: string[];
  activeCaptionLanguage: string;
  audioTrackCount: number;
  videoTrackCount: number;
  provenance: ExportProvenance;
  warnings: string[];
  /** Git commit of the build when supplied by build environment. */
  buildCommit?: string;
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
  creator?: CreatorState;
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
  /** True when the recorder stopped on an error or a source track ended before a manual stop. */
  interrupted?: boolean;
  /** True when the clip was rebuilt from browser storage after a reload or crash. */
  recovered?: boolean;
  /** Browser storage session this clip belongs to; kept for interrupted and recovered clips. */
  storedSessionId?: string;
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
  paused: boolean;
  pausedAt: number | null;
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
  multiviewOpen: boolean;
  creatorOpen: boolean;
  ftb: boolean;
  record: RecordState;
  stream: StreamState;
  recordings: RecordingClip[];
  toasts: Toast[];
  replay: ReplayUiState;
}
