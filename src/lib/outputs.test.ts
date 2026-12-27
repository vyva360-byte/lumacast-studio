import { describe, expect, it } from 'vitest';
import type { InputDef, ProjectSettings } from '../types';
import { normalizeOutput2, output2FromValue, output2Options, output2Value, resolveOutput2 } from './outputs';

function inputs(): InputDef[] {
  return [
    { id: 'cam-a', type: 'demo', name: 'Studio Wide', demoKind: 'wide', hasAudio: false, volume: 1, muted: false },
    { id: 'gfx-a', type: 'image', name: 'Lower Third', hasAudio: false, volume: 1, muted: false },
  ];
}

describe('Output 2 source normalization', () => {
  it('treats a missing source as absent so older projects stay unchanged', () => {
    expect(normalizeOutput2(undefined)).toBeUndefined();
    expect(normalizeOutput2(null)).toBeUndefined();
    expect(normalizeOutput2('preview')).toBeUndefined();
    expect(normalizeOutput2([])).toBeUndefined();
  });

  it('accepts Program, Preview and an input reference', () => {
    expect(normalizeOutput2({ source: 'program' })).toEqual({ source: 'program' });
    expect(normalizeOutput2({ source: 'preview' })).toEqual({ source: 'preview' });
    expect(normalizeOutput2({ source: 'preview', inputId: 'stale' })).toEqual({ source: 'preview' });
    expect(normalizeOutput2({ source: 'input', inputId: 'cam-a' })).toEqual({ source: 'input', inputId: 'cam-a' });
    expect(normalizeOutput2({ source: 'input' })).toEqual({ source: 'input', inputId: null });
    expect(normalizeOutput2({ source: 'input', inputId: 7 })).toEqual({ source: 'input', inputId: null });
    expect(normalizeOutput2({ source: 'unknown', inputId: 'cam-a' })).toEqual({ source: 'program' });
  });
});

describe('Output 2 resolution', () => {
  const settings = (output2: ProjectSettings['output2']): Pick<ProjectSettings, 'output2'> => ({ output2 });

  it('falls back to Program when there is no source or no matching input', () => {
    expect(resolveOutput2(undefined, inputs())).toEqual({ source: 'program' });
    expect(resolveOutput2(settings(undefined), inputs())).toEqual({ source: 'program' });
    expect(resolveOutput2(settings({ source: 'input', inputId: null }), inputs())).toEqual({ source: 'program' });
    expect(resolveOutput2(settings({ source: 'input', inputId: 'gone' }), inputs())).toEqual({ source: 'program' });
    // Without an input list the reference is trusted as written.
    expect(resolveOutput2(settings({ source: 'input', inputId: 'gone' }))).toEqual({ source: 'input', inputId: 'gone' });
  });

  it('keeps valid Preview and input sources', () => {
    expect(resolveOutput2(settings({ source: 'preview' }), inputs())).toEqual({ source: 'preview' });
    expect(resolveOutput2(settings({ source: 'input', inputId: 'cam-a' }), inputs())).toEqual({ source: 'input', inputId: 'cam-a' });
  });
});

describe('Output 2 select values and labels', () => {
  it('converts between a source object and a select value', () => {
    expect(output2Value({ source: 'program' })).toBe('program');
    expect(output2Value({ source: 'preview' })).toBe('preview');
    expect(output2Value({ source: 'input', inputId: 'cam-a' })).toBe('input:cam-a');
    expect(output2Value({ source: 'input', inputId: null })).toBe('program');

    expect(output2FromValue('program')).toEqual({ source: 'program' });
    expect(output2FromValue('preview')).toEqual({ source: 'preview' });
    expect(output2FromValue('input:cam-a')).toEqual({ source: 'input', inputId: 'cam-a' });
    expect(output2FromValue('input:camera:2')).toEqual({ source: 'input', inputId: 'camera:2' });
    expect(output2FromValue('input:')).toEqual({ source: 'program' });
    expect(output2FromValue('')).toEqual({ source: 'program' });
    expect(output2FromValue('something-else')).toEqual({ source: 'program' });

    for (const source of [{ source: 'program' as const }, { source: 'preview' as const }, { source: 'input' as const, inputId: 'gfx-a' }]) {
      expect(output2FromValue(output2Value(source))).toEqual(source);
    }
  });

  it('lists Program, Preview and every input in deck order', () => {
    expect(output2Options(inputs())).toEqual([
      { value: 'program', label: 'Program' },
      { value: 'preview', label: 'Preview' },
      { value: 'input:cam-a', label: 'Studio Wide' },
      { value: 'input:gfx-a', label: 'Lower Third' },
    ]);
  });
});
