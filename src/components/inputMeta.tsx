import { Camera, Film, Image as ImageIcon, Layers, Mic, Monitor, Music, Palette, Radio, Repeat, Type } from 'lucide-react';
import type { InputDef, InputType } from '../types';

export function TypeIcon({ input, size = 14 }: { input: Pick<InputDef, 'type' | 'demoKind'>; size?: number }) {
  switch (input.type) {
    case 'camera':
      return <Camera size={size} />;
    case 'screen':
      return <Monitor size={size} />;
    case 'video':
      return <Film size={size} />;
    case 'image':
      return <ImageIcon size={size} />;
    case 'audio':
      return <Music size={size} />;
    case 'mic':
      return <Mic size={size} />;
    case 'color':
      return <Palette size={size} />;
    case 'title':
      return <Type size={size} />;
    case 'scene':
      return <Layers size={size} />;
    case 'replay':
      return <Repeat size={size} />;
    default:
      return <Radio size={size} />;
  }
}

export function typeAccent(type: InputType): string {
  switch (type) {
    case 'camera':
    case 'screen':
      return '#ff8a5b';
    case 'video':
      return '#7bb8ff';
    case 'image':
      return '#6fe3c1';
    case 'audio':
      return '#f5b95c';
    case 'mic':
      return '#ff9f6b';
    case 'color':
      return '#bf9cff';
    case 'title':
      return '#c8f560';
    case 'scene':
      return '#59d2ff';
    case 'replay':
      return '#ffb340';
    case 'demo':
    default:
      return '#95a6b8';
  }
}

export function typeLabel(input: Pick<InputDef, 'type' | 'demoKind'>): string {
  if (input.type === 'audio' && input.demoKind === 'pad') return 'Synth pad';
  if (input.type === 'title') {
    switch (input.demoKind) {
      default:
        return 'Graphic';
    }
  }
  const labels: Record<InputType, string> = {
    camera: 'Camera',
    screen: 'Screen capture',
    video: 'Video file',
    image: 'Image',
    audio: 'Audio',
    mic: 'Microphone',
    color: 'Solid colour',
    title: 'Graphic',
    scene: 'Scene',
    replay: 'Replay',
    demo: 'Demo feed',
  };
  return labels[input.type];
}
