import type { LayerPreset, TransitionType } from './types';

export type { LayerPreset, TransitionType };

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
