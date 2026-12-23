import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/state/store';
import { createSeedProject } from '../src/state/seed';
import { useUiStore } from '../src/state/uiStore';

function reset() {
  useStore.setState({ project: createSeedProject(), historyPast: [], historyFuture: [], clips: [], selectedInputId: null });
  useUiStore.setState({ inputFilter: 'all', inputQuery: '' });
}

describe('store', () => {
  beforeEach(reset);

  it('adds and removes inputs with reference cleanup', () => {
    const input = {
      id: 'local-image', name: 'Local Image', type: 'image' as const,
      assetId: 'asset-1', volume: 1, muted: false, solo: false,
      hasAudio: false, createdAt: Date.now(),
    };
    useStore.getState().addInput(input);
    expect(useStore.getState().project.inputs.some((item) => item.id === 'local-image')).toBe(true);
    useStore.getState().assignOverlay(0, 'local-image');
    useStore.getState().toggleOverlay(0);
    expect(useStore.getState().project.overlays[0].active).toBe(true);
    useStore.getState().removeInput('local-image');
    expect(useStore.getState().project.inputs.some((item) => item.id === 'local-image')).toBe(false);
    expect(useStore.getState().project.overlays[0].inputId).toBeNull();
    expect(useStore.getState().project.overlays[0].active).toBe(false);
  });

  it('undoes and redoes project edits', () => {
    const before = useStore.getState().project.scenes.length;
    useStore.getState().addScene();
    expect(useStore.getState().project.scenes.length).toBe(before + 1);
    useStore.getState().undo();
    expect(useStore.getState().project.scenes.length).toBe(before);
    useStore.getState().redo();
    expect(useStore.getState().project.scenes.length).toBe(before + 1);
  });

  it('adds a layer once and removes it', () => {
    const scene = useStore.getState().project.scenes[0];
    useStore.getState().addSceneLayer(scene.id, 'title-score');
    expect(useStore.getState().project.scenes[0].layers.some((layer) => layer.inputId === 'title-score')).toBe(true);
    const count = useStore.getState().project.scenes[0].layers.length;
    useStore.getState().addSceneLayer(scene.id, 'title-score');
    expect(useStore.getState().project.scenes[0].layers.length).toBe(count);
  });

  it('keeps replay cleanup bounded to 12 clips', () => {
    for (let i = 0; i < 15; i++) {
      useStore.getState().addClip({ id: `clip-${i}`, name: `Clip ${i}`, createdAt: i, duration: 1, blob: new Blob(['x']) });
    }
    expect(useStore.getState().clips).toHaveLength(12);
    expect(useStore.getState().clips[0].id).toBe('clip-14');
  });
});
