import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAsset } from '../lib/idb';
import { resolveOutput2 } from '../lib/outputs';
import { useStudio } from './store';
import type { InputDef } from '../types';

vi.mock('../lib/idb', () => ({
  deleteAsset: vi.fn(() => Promise.resolve()),
}));

const deleteAssetMock = vi.mocked(deleteAsset);

function colourInput(id = 'color-test'): InputDef {
  return { id, type: 'color', name: 'Test Colour', color: '#123456', hasAudio: false, volume: 1, muted: false };
}

beforeEach(() => {
  useStudio.getState().resetAll();
  deleteAssetMock.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('undo and redo history', () => {
  it('undoes and redoes adding an input', () => {
    const store = useStudio.getState();
    expect(store.past).toHaveLength(0);
    expect(store.future).toHaveLength(0);

    store.addInput(colourInput());
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'color-test')).toBe(true);
    expect(useStudio.getState().past).toHaveLength(1);

    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'color-test')).toBe(false);
    expect(useStudio.getState().past).toHaveLength(0);
    expect(useStudio.getState().future).toHaveLength(1);

    useStudio.getState().redo();
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'color-test')).toBe(true);
    expect(useStudio.getState().past).toHaveLength(1);
    expect(useStudio.getState().future).toHaveLength(0);
  });

  it('undoes removing an input and restores the removed reference state', () => {
    const store = useStudio.getState();
    store.removeInput('title-lower');
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'title-lower')).toBe(false);
    expect(useStudio.getState().project.overlays[0]).toBeNull();

    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'title-lower')).toBe(true);
    expect(useStudio.getState().project.overlays[0]).toBe('title-lower');
    expect(useStudio.getState().project.overlayActive[0]).toBe(true);
  });

  it('undoes reordering and overlay assignment changes', () => {
    const store = useStudio.getState();
    const firstBefore = store.project.inputs[0].id;
    store.reorderInput('demo-skyline', 'demo-wide');
    expect(useStudio.getState().project.inputs[0].id).toBe('demo-skyline');
    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs[0].id).toBe(firstBefore);

    useStudio.getState().clearOverlay(0);
    expect(useStudio.getState().project.overlays[0]).toBeNull();
    useStudio.getState().undo();
    expect(useStudio.getState().project.overlays[0]).toBe('title-lower');
    expect(useStudio.getState().project.overlayActive[0]).toBe(true);
  });

  it('clears the redo stack after a new edit and keeps live switches out of history', () => {
    useStudio.getState().addInput(colourInput());
    useStudio.getState().undo();
    expect(useStudio.getState().future).toHaveLength(1);

    // Switching buses is a live action, not an edit.
    useStudio.getState().setPreview('demo-bars');
    useStudio.getState().swapBuses();
    expect(useStudio.getState().future).toHaveLength(1);
    expect(useStudio.getState().past).toHaveLength(0);

    useStudio.getState().addInput(colourInput('color-second'));
    expect(useStudio.getState().future).toHaveLength(0);
    expect(useStudio.getState().past).toHaveLength(1);
  });

  it('undo and redo preserve the live Program, Preview and overlay on/off state', () => {
    const store = useStudio.getState();
    store.updateInput('title-lower', (input) => ({
      ...input,
      title: { ...input.title!, heading: 'Edited Headline' },
    }));
    // Live actions after the edit: switch buses and hide Overlay 1.
    useStudio.getState().setPreview('demo-bars');
    useStudio.getState().swapBuses();
    useStudio.getState().toggleOverlay(0);
    expect(useStudio.getState().project.programId).toBe('demo-bars');
    expect(useStudio.getState().project.previewId).toBe('demo-wide');
    expect(useStudio.getState().project.overlayActive[0]).toBe(false);

    useStudio.getState().undo();
    let project = useStudio.getState().project;
    expect(project.inputs.find((i) => i.id === 'title-lower')?.title?.heading).toBe('Maya Chen');
    expect(project.programId).toBe('demo-bars');
    expect(project.previewId).toBe('demo-wide');
    expect(project.overlayActive[0]).toBe(false);

    useStudio.getState().redo();
    project = useStudio.getState().project;
    expect(project.inputs.find((i) => i.id === 'title-lower')?.title?.heading).toBe('Edited Headline');
    expect(project.programId).toBe('demo-bars');
    expect(project.previewId).toBe('demo-wide');
    expect(project.overlayActive[0]).toBe(false);
  });

  it('falls back to the snapshot buses when undo removes the source that is live', () => {
    useStudio.getState().addInput(colourInput());
    useStudio.getState().setPreview('color-test');
    useStudio.getState().swapBuses();
    expect(useStudio.getState().project.programId).toBe('color-test');

    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.some((i) => i.id === 'color-test')).toBe(false);
    expect(useStudio.getState().project.programId).toBe('demo-wide');
    expect(useStudio.getState().project.previewId).not.toBe('color-test');
  });

  it('undoing an overlay clear restores its assigned, active slot', () => {
    useStudio.getState().clearOverlay(0);
    expect(useStudio.getState().project.overlays[0]).toBeNull();
    useStudio.getState().undo();
    expect(useStudio.getState().project.overlays[0]).toBe('title-lower');
    expect(useStudio.getState().project.overlayActive[0]).toBe(true);
  });

  it('groups rapid edits of one input into a single undo step', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
    const rename = (heading: string) => {
      useStudio.getState().updateInput('title-lower', (input) => ({
        ...input,
        title: { ...input.title!, heading },
      }));
    };

    rename('M');
    vi.advanceTimersByTime(200);
    rename('Ma');
    vi.advanceTimersByTime(200);
    rename('Maya');
    expect(useStudio.getState().past).toHaveLength(1);

    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.find((i) => i.id === 'title-lower')?.title?.heading).toBe('Maya Chen');
    useStudio.getState().redo();
    expect(useStudio.getState().project.inputs.find((i) => i.id === 'title-lower')?.title?.heading).toBe('Maya');

    vi.advanceTimersByTime(1000);
    rename('Maya Q');
    expect(useStudio.getState().past).toHaveLength(2);
  });

  it('keeps automatic loading updates and history resets out of the undo stack', () => {
    useStudio.getState().updateInput('title-lower', { loading: true }, false);
    expect(useStudio.getState().past).toHaveLength(0);

    useStudio.getState().addInput(colourInput());
    expect(useStudio.getState().past).toHaveLength(1);
    useStudio.getState().resetHistory();
    expect(useStudio.getState().past).toHaveLength(0);
    expect(useStudio.getState().future).toHaveLength(0);
  });

  it('clears both history stacks when the demo production resets', () => {
    useStudio.getState().addInput(colourInput());
    useStudio.getState().undo();
    useStudio.getState().resetAll();
    expect(useStudio.getState().past).toHaveLength(0);
    expect(useStudio.getState().future).toHaveLength(0);
  });
});

describe('Release 1.1 mixer, Output 2 and multiview state', () => {
  it('undoes channel audio edits and keeps view toggles out of history', () => {
    const store = useStudio.getState();
    const pad = store.project.inputs.find((input) => input.name === 'Control Room Pad')!;
    store.updateInput(pad.id, (input) => ({
      ...input,
      audio: {
        gainDb: 6,
        eq: { low: 3, mid: 0, high: 0 },
        compressor: { enabled: true, threshold: -30, ratio: 6 },
        gate: { enabled: false, threshold: -45, releaseMs: 200 },
        routing: { master: true, a: true, b: false },
      },
    }));
    expect(useStudio.getState().project.inputs.find((input) => input.id === pad.id)?.audio?.gainDb).toBe(6);
    expect(useStudio.getState().past).toHaveLength(1);

    useStudio.getState().setSettings({ audioBuses: { aVolume: 0.6, bVolume: 0.82, headphoneVolume: 0.7, headphoneCue: 'a' } });
    expect(useStudio.getState().past).toHaveLength(2);
    expect(useStudio.getState().project.settings.audioBuses?.headphoneCue).toBe('a');

    // View switches are live actions, not edits.
    useStudio.getState().toggleMultiview();
    expect(useStudio.getState().multiviewOpen).toBe(true);
    expect(useStudio.getState().past).toHaveLength(2);
    useStudio.getState().toggleMultiview();
    expect(useStudio.getState().multiviewOpen).toBe(false);

    useStudio.getState().undo();
    expect(useStudio.getState().project.settings.audioBuses).toBeUndefined();
    expect(useStudio.getState().project.inputs.find((input) => input.id === pad.id)?.audio?.gainDb).toBe(6);
    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.find((input) => input.id === pad.id)?.audio).toBeUndefined();
    useStudio.getState().redo();
    expect(useStudio.getState().project.inputs.find((input) => input.id === pad.id)?.audio?.routing.a).toBe(true);

    useStudio.getState().toggleMultiview();
    useStudio.getState().resetAll();
    expect(useStudio.getState().multiviewOpen).toBe(false);
  });

  it('undoes Master limiter, bitrate and Restart on take edits', () => {
    const store = useStudio.getState();
    const clip: InputDef = {
      id: 'video-undo', type: 'video', name: 'Undo Clip', hasAudio: true, volume: 1, muted: false,
      assetId: 'asset-undo', loop: false, playbackRate: 1,
    };
    store.addInput(clip);
    store.setSettings({ masterLimiter: { enabled: true, threshold: -12 }, encoding: { recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 } });
    store.updateInput(clip.id, { restartOnTake: true });
    expect(useStudio.getState().past).toHaveLength(3);
    expect(useStudio.getState().project.inputs.find((input) => input.id === clip.id)?.restartOnTake).toBe(true);

    useStudio.getState().undo();
    expect(useStudio.getState().project.inputs.find((input) => input.id === clip.id)?.restartOnTake).toBeUndefined();
    useStudio.getState().undo();
    expect(useStudio.getState().project.settings.masterLimiter).toBeUndefined();
    expect(useStudio.getState().project.settings.encoding).toBeUndefined();
    useStudio.getState().redo();
    expect(useStudio.getState().project.settings.masterLimiter).toEqual({ enabled: true, threshold: -12 });
    expect(useStudio.getState().project.settings.encoding).toEqual({ recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 });
  });

  it('resets Output 2 to Program when its input is removed', () => {
    const store = useStudio.getState();
    store.setSettings({ output2: { source: 'input', inputId: 'demo-wide' } });
    expect(useStudio.getState().project.settings.output2).toEqual({ source: 'input', inputId: 'demo-wide' });
    store.removeInput('demo-wide');
    const project = useStudio.getState().project;
    expect(project.settings.output2).toEqual({ source: 'program' });
    expect(resolveOutput2(project.settings, project.inputs)).toEqual({ source: 'program' });
  });
});

describe('stored media cleanup', () => {
  const imageInput = (id: string, assetId: string): InputDef => ({
    id,
    type: 'image',
    name: 'Stored Image',
    assetId,
    hasAudio: false,
    volume: 1,
    muted: false,
  });

  it('keeps removed media until history can no longer restore it, then deletes it', () => {
    const store = useStudio.getState();
    store.addInput(imageInput('img-1', 'asset-1'));
    store.removeInput('img-1');
    expect(deleteAssetMock).not.toHaveBeenCalled();

    useStudio.getState().undo();
    expect(deleteAssetMock).not.toHaveBeenCalled();
    useStudio.getState().redo();
    expect(deleteAssetMock).not.toHaveBeenCalled();

    // Push the snapshot that holds the removed input past the 60-step history limit.
    for (let i = 0; i < 61; i += 1) useStudio.getState().addInput(colourInput(`color-${i}`));
    expect(deleteAssetMock).toHaveBeenCalledTimes(1);
    expect(deleteAssetMock).toHaveBeenCalledWith('asset-1');
  });

  it('deletes removed media when a new edit clears the redo branch', () => {
    const store = useStudio.getState();
    store.addInput(imageInput('img-2', 'asset-2'));
    store.undo();
    expect(deleteAssetMock).not.toHaveBeenCalled();

    store.addInput(colourInput('color-after-undo'));
    expect(deleteAssetMock).toHaveBeenCalledTimes(1);
    expect(deleteAssetMock).toHaveBeenCalledWith('asset-2');
  });

  it('keeps media shared by duplicate inputs until the last reference leaves history', () => {
    const store = useStudio.getState();
    store.addInput(imageInput('img-3', 'asset-3'));
    store.insertInputAfter('img-3', imageInput('img-4', 'asset-3'));
    store.removeInput('img-3');
    expect(deleteAssetMock).not.toHaveBeenCalled();

    store.resetHistory();
    expect(deleteAssetMock).not.toHaveBeenCalled();

    store.removeInput('img-4');
    expect(deleteAssetMock).not.toHaveBeenCalled();
    store.resetHistory();
    expect(deleteAssetMock).toHaveBeenCalledTimes(1);
    expect(deleteAssetMock).toHaveBeenCalledWith('asset-3');
  });

  it('deletes removed media when the history resets after an undo branch closes', () => {
    const store = useStudio.getState();
    store.addInput(imageInput('img-5', 'asset-5'));
    store.undo();
    expect(deleteAssetMock).not.toHaveBeenCalled();
    store.resetHistory();
    expect(deleteAssetMock).toHaveBeenCalledTimes(1);
    expect(deleteAssetMock).toHaveBeenCalledWith('asset-5');
  });

  it('keeps media of a replaced project so saved files can reopen it', () => {
    const store = useStudio.getState();
    store.addInput(imageInput('img-6', 'asset-6'));
    const current = useStudio.getState().project;
    useStudio.setState({
      project: { ...current, inputs: current.inputs.filter((input) => input.id !== 'img-6') },
    });
    useStudio.getState().resetHistory();
    expect(deleteAssetMock).not.toHaveBeenCalled();
  });
});
