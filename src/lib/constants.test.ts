import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../state/seed';
import { filterDeckInputs } from './constants';

describe('filterDeckInputs', () => {
  const inputs = createSeedProject().inputs;

  it('filters by category', () => {
    expect(filterDeckInputs(inputs, 'scenes').map((input) => input.id)).toEqual(['scene-split', 'scene-pip']);
    expect(filterDeckInputs(inputs, 'all').map((input) => input.id)).toEqual(inputs.map((input) => input.id));
  });

  it('narrows by search text, ignoring case and surrounding spaces', () => {
    expect(filterDeckInputs(inputs, 'all', '  skyline ').map((input) => input.id)).toEqual(['demo-skyline']);
    expect(filterDeckInputs(inputs, 'all', 'TITLE').map((input) => input.id)).toEqual([]);
    expect(filterDeckInputs(inputs, 'graphics', 'ticker').map((input) => input.id)).toEqual(['title-ticker']);
  });

  it('combines category and search text', () => {
    expect(filterDeckInputs(inputs, 'media', 'skyline')).toEqual([]);
    expect(filterDeckInputs(inputs, 'scenes', 'anchor').map((input) => input.id)).toEqual(['scene-pip']);
    expect(filterDeckInputs(inputs, 'all', '   ').map((input) => input.id)).toEqual(inputs.map((input) => input.id));
  });
});
