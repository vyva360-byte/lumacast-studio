import type { InputDef, Output2Settings, ProjectSettings } from '../types';

export interface Output2Option {
  value: string;
  label: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the optional Output 2 source from project settings. */
export function normalizeOutput2(raw: unknown): Output2Settings | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.source === 'preview') return { source: 'preview' };
  if (raw.source === 'input') {
    return { source: 'input', inputId: typeof raw.inputId === 'string' && raw.inputId ? raw.inputId : null };
  }
  return { source: 'program' };
}

/** Resolves the Output 2 source, dropping an input reference that no longer exists. */
export function resolveOutput2(settings: Pick<ProjectSettings, 'output2'> | undefined, inputs?: InputDef[]): Output2Settings {
  const raw = settings?.output2;
  if (!raw || raw.source === 'program') return { source: 'program' };
  if (raw.source === 'preview') return { source: 'preview' };
  if (raw.source === 'input' && raw.inputId) {
    if (!inputs || inputs.some((input) => input.id === raw.inputId)) {
      return { source: 'input', inputId: raw.inputId };
    }
  }
  return { source: 'program' };
}

export function output2Value(output2: Output2Settings): string {
  if (output2.source === 'preview') return 'preview';
  if (output2.source === 'input' && output2.inputId) return `input:${output2.inputId}`;
  return 'program';
}

export function output2FromValue(value: string): Output2Settings {
  if (value === 'preview') return { source: 'preview' };
  if (value.startsWith('input:') && value.length > 6) return { source: 'input', inputId: value.slice(6) };
  return { source: 'program' };
}

export function output2Options(inputs: InputDef[]): Output2Option[] {
  return [
    { value: 'program', label: 'Program' },
    { value: 'preview', label: 'Preview' },
    ...inputs.map((input) => ({ value: `input:${input.id}`, label: input.name })),
  ];
}

