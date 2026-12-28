import type { Box, DeckFilter, InputDef, InputType, LayerPreset, TitleKind, TransitionType } from '../types';

export const DECK_FILTERS: { id: DeckFilter; label: string; types: InputType[] | null }[] = [
  { id: 'all', label: 'All', types: null },
  { id: 'live', label: 'Live', types: ['camera', 'screen', 'mic', 'demo'] },
  { id: 'media', label: 'Media', types: ['video', 'image', 'audio', 'replay'] },
  { id: 'graphics', label: 'Graphics', types: ['title', 'color'] },
  { id: 'scenes', label: 'Scenes', types: ['scene'] },
];

/** Inputs in the order shown by the Input deck for a given filter and search text. */
export function filterDeckInputs(inputs: InputDef[], filter: DeckFilter, query = ''): InputDef[] {
  const active = DECK_FILTERS.find((item) => item.id === filter) ?? DECK_FILTERS[0];
  const needle = query.trim().toLowerCase();
  return inputs.filter((input) => {
    if (active.types && !active.types.includes(input.type)) return false;
    return !needle || input.name.toLowerCase().includes(needle);
  });
}

export const PRESET_LABELS: Record<LayerPreset, string> = {
  full: 'Full frame',
  pip: 'Picture-in-picture · top right',
  'pip-left': 'Picture-in-picture · top left',
  'pip-bottom-left': 'Picture-in-picture · bottom left',
  'pip-bottom-right': 'Picture-in-picture · bottom right',
  'half-left': 'Split · left half',
  'half-right': 'Split · right half',
  sidebar: 'Sidebar · right third',
  'lower-third': 'Lower third',
  custom: 'Custom layout',
};

export const LAYER_PRESETS: Record<LayerPreset, Box> = {
  full: { x: 0, y: 0, w: 1, h: 1 },
  pip: { x: 0.662, y: 0.052, w: 0.305, h: 0.305 },
  'pip-left': { x: 0.033, y: 0.052, w: 0.305, h: 0.305 },
  'pip-bottom-left': { x: 0.033, y: 0.643, w: 0.305, h: 0.305 },
  'pip-bottom-right': { x: 0.662, y: 0.643, w: 0.305, h: 0.305 },
  'half-left': { x: 0, y: 0, w: 0.5, h: 1 },
  'half-right': { x: 0.5, y: 0, w: 0.5, h: 1 },
  sidebar: { x: 0.68, y: 0, w: 0.32, h: 1 },
  'lower-third': { x: 0.06, y: 0.68, w: 0.62, h: 0.22 },
  // Custom layers carry their own box on the layer. This entry is only a safe fallback.
  custom: { x: 0, y: 0, w: 1, h: 1 },
};

export const SCENE_PRESETS: LayerPreset[] = [
  'full',
  'pip',
  'pip-left',
  'pip-bottom-left',
  'pip-bottom-right',
  'half-left',
  'half-right',
  'sidebar',
  'lower-third',
];

export const OVERLAY_PRESETS: LayerPreset[] = ['full', 'pip', 'pip-left', 'pip-bottom-left'];

export const TRANSITIONS: { type: TransitionType; label: string; hint: string }[] = [
  { type: 'fade', label: 'Fade', hint: 'Cross dissolve' },
  { type: 'zoom', label: 'Zoom', hint: 'Zoom through' },
  { type: 'wipe', label: 'Wipe', hint: 'Horizontal wipe' },
  { type: 'wipeV', label: 'Vertical wipe', hint: 'Vertical wipe' },
  { type: 'slide', label: 'Slide', hint: 'Horizontal slide' },
  { type: 'slideV', label: 'Vertical slide', hint: 'Vertical slide' },
  { type: 'fly', label: 'Fly', hint: 'Fly in with depth' },
  { type: 'crosszoom', label: 'Cross zoom', hint: 'Zoom blend' },
  { type: 'flyrotate', label: 'Fly rotate', hint: 'Rotating fly' },
  { type: 'cube', label: 'Cube', hint: 'Cube turn' },
  { type: 'cubezoom', label: 'Cube zoom', hint: 'Cube turn with zoom' },
  { type: 'merge', label: 'Merge', hint: 'Merge through center' },
];

export const TRANSITION_LABELS: Record<TransitionType, string> = {
  cut: 'Cut',
  fade: 'Fade',
  zoom: 'Zoom',
  wipe: 'Wipe',
  wipeV: 'Vertical wipe',
  slide: 'Slide',
  slideV: 'Vertical slide',
  fly: 'Fly',
  crosszoom: 'Cross zoom',
  flyrotate: 'Fly rotate',
  cube: 'Cube',
  cubezoom: 'Cube zoom',
  merge: 'Merge',
};

export const TYPE_LABELS: Record<InputType, string> = {
  camera: 'Camera',
  screen: 'Screen',
  video: 'Video',
  image: 'Image',
  audio: 'Audio',
  mic: 'Microphone',
  color: 'Colour',
  title: 'Graphic',
  scene: 'Scene',
  replay: 'Replay',
  demo: 'Demo feed',
};

export const TITLE_KIND_LABELS: Record<TitleKind, string> = {
  lower: 'Lower third',
  score: 'Scoreboard',
  ticker: 'News ticker',
  ident: 'Station ident',
};

export const COLOR_SWATCHES = [
  '#c8f560',
  '#ffb340',
  '#ff5d6c',
  '#4fd6ff',
  '#9d7bff',
  '#f5f1e8',
  '#1d2836',
  '#12b886',
];

export const TITLE_ACCENTS = ['#c8f560', '#ffb340', '#ff5d6c', '#4fd6ff', '#ffffff', '#9d7bff'];

export const DEMO_OPTIONS = [
  { kind: 'wide', label: 'Studio wide' },
  { kind: 'skyline', label: 'City skyline' },
  { kind: 'guest', label: 'Guest camera' },
  { kind: 'virtual', label: 'Virtual set' },
  { kind: 'bars', label: 'Colour bars' },
  { kind: 'countdown', label: 'Show countdown' },
] as const;

export const CHROMA_KEYS = ['#00b140', '#1c8cff', '#00d084'];
