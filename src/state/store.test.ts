import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStudio } from './store';
import type { InputDef } from '../types';

function colourInput(id = 'color-test'): InputDef {
  return { id, type: 'color', name: 'Test Colour', color: '#123456', hasAudio: false, volume: 1, muted: false };
}

beforeEach(() => {
  useStudio.getState().resetAll();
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
