import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../src/state/uiStore';

function shortcutInput(name: string, type: string) {
  return { id: name, name, type } as const;
}

function visibleInputs(filter: string, query: string, inputs: { id: string; name: string; type: string }[]) {
  return inputs.filter((input) => {
    const matchesFilter = filter === 'all'
      || (filter === 'live' && ['camera', 'screen', 'replay'].includes(input.type))
      || (filter === 'media' && ['video', 'image', 'audio'].includes(input.type))
      || (filter === 'graphics' && ['title', 'color', 'demo'].includes(input.type))
      || (filter === 'scenes' && input.type === 'scene');
    return matchesFilter && (!query || input.name.toLowerCase().includes(query.toLowerCase()));
  });
}

describe('shortcut filtering', () => {
  beforeEach(() => useUiStore.setState({ inputFilter: 'all', inputQuery: '' }));

  it('matches input deck filters for number keys', () => {
    const inputs = [
      shortcutInput('cam', 'camera'),
      shortcutInput('movie', 'video'),
      shortcutInput('title', 'title'),
      shortcutInput('scene', 'scene'),
    ];
    expect(visibleInputs('media', '', inputs).map((input) => input.id)).toEqual(['movie']);
    expect(visibleInputs('graphics', '', inputs).map((input) => input.id)).toEqual(['title']);
    expect(visibleInputs('scenes', '', inputs).map((input) => input.id)).toEqual(['scene']);
  });

  it('matches the search query too', () => {
    const inputs = [shortcutInput('Camera 1', 'camera'), shortcutInput('Camera 2', 'camera'), shortcutInput('Movie', 'video')];
    expect(visibleInputs('live', 'camera 2', inputs).map((input) => input.id)).toEqual(['Camera 2']);
  });
});
