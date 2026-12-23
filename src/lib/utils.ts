export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(value)) return [0, 177, 64];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function coverCrop(sourceWidth: number, sourceHeight: number, targetWidth: number, targetHeight: number) {
  const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: (targetWidth - width) / 2,
    y: (targetHeight - height) / 2,
    width,
    height,
  };
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe % 1) * fps);
  return [hours, minutes, secs].map((part) => String(part).padStart(2, '0')).join(':') + ':' + String(frames).padStart(2, '0');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function onAirIds(project: {
  programId: string;
  inputs: { id: string; type: string; sceneId?: string; hasAudio?: boolean }[];
  scenes: { id: string; layers: { inputId: string }[] }[];
  overlays: { inputId: string | null; active: boolean }[];
}, includeAudio = false): Set<string> {
  const ids = new Set<string>();
  const inputMap = new Map(project.inputs.map((input) => [input.id, input]));
  const sceneMap = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const add = (id: string | null | undefined, depth = 0): void => {
    if (!id || depth > 4) return;
    const input = inputMap.get(id);
    if (!input) return;
    ids.add(id);
    if (input.type === 'scene') {
      const scene = input.sceneId ? sceneMap.get(input.sceneId) : sceneMap.get(input.id);
      scene?.layers.forEach((layer) => add(layer.inputId, depth + 1));
    }
  };
  add(project.programId);
  project.overlays.filter((slot) => slot.active).forEach((slot) => add(slot.inputId));
  if (!includeAudio) return ids;
  for (const id of [...ids]) {
    const input = inputMap.get(id);
    if (input?.type === 'scene') {
      const scene = input.sceneId ? sceneMap.get(input.sceneId) : undefined;
      scene?.layers.forEach((layer) => {
        const child = inputMap.get(layer.inputId);
        if (child?.hasAudio) ids.add(child.id);
      });
    }
  }
  return ids;
}