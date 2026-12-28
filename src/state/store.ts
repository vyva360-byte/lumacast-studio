import { create } from 'zustand';
import { sweepRemovedAssets, trackRemovedAssets } from '../lib/assetCleanup';
import { cleanProjectReferences } from '../lib/project';
import { createSeedProject } from './seed';
import type {
  ContextMenuState,
  DeckFilter,
  InputDef,
  ModalName,
  Project,
  RecordingClip,
  RecordState,
  ReplayClipMeta,
  RightTab,
  StreamState,
  StudioState,
  Toast,
} from '../types';

interface StudioActions {
  setProjectName: (name: string) => void;
  setTransitionType: (type: Project['transitionType']) => void;
  setTransitionDuration: (ms: number) => void;
  setSettings: (patch: Partial<Project['settings']>) => void;

  setPreview: (id: string) => void;
  /** Swaps preview and program buses. Returns the old/new ids. */
  swapBuses: () => { from: string | null; to: string | null } | null;
  addInput: (input: InputDef, select?: boolean) => void;
  insertInputAfter: (afterId: string, input: InputDef) => void;
  removeInput: (id: string) => void;
  updateInput: (id: string, patch: Partial<InputDef> | ((input: InputDef) => InputDef), recordHistory?: boolean) => void;
  reorderInput: (dragId: string, overId: string) => void;

  assignOverlay: (inputId: string, channel: number) => void;
  toggleOverlay: (channel: number) => void;
  clearOverlay: (channel: number) => void;

  setSelectedId: (id: string | null) => void;
  setRightTab: (tab: RightTab) => void;
  setDeckFilter: (filter: DeckFilter) => void;
  setDeckQuery: (query: string) => void;
  openModal: (modal: ModalName) => void;
  closeModal: () => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  toggleCleanOutput: () => void;
  toggleMultiview: () => void;
  toggleFtb: () => void;

  pushToast: (message: string, tone?: Toast['tone']) => void;
  dismissToast: (id: string) => void;

  setRecord: (patch: Partial<RecordState>) => void;
  setStream: (patch: Partial<StreamState>) => void;
  addRecording: (clip: RecordingClip) => void;
  removeRecording: (id: string) => void;

  setReplayArmed: (armed: boolean) => void;
  setReplayMarks: (markIn: number | null, markOut: number | null) => void;
  addReplayMeta: (clip: ReplayClipMeta, input: InputDef) => void;
  resetAll: () => void;

  past: Project[];
  future: Project[];
  undo: () => void;
  redo: () => void;
  resetHistory: () => void;
}

export type StudioStore = StudioState & StudioActions;

const HISTORY_LIMIT = 60;
const COALESCE_MS = 650;

/** Restores an edited project snapshot without rewinding live bus and overlay on/off state. */
function mergeRestoredProject(restored: Project, current: Project): Project {
  const valid = new Set(restored.inputs.map((input) => input.id));
  const keepLive = (liveId: string | null, fallback: string | null): string | null =>
    liveId && valid.has(liveId) ? liveId : fallback;
  const programId = keepLive(current.programId, restored.programId);
  const previewId = keepLive(current.previewId, restored.previewId);
  const overlayActive = restored.overlays.map((id, i) => {
    if (current.overlays[i] === id) return Boolean(current.overlayActive[i]);
    return Boolean(id && restored.overlayActive[i]);
  });
  return { ...restored, programId, previewId, overlayActive };
}

export const useStudio = create<StudioStore>((set, get) => {
  // Consecutive edits with the same key (typing, dragging a slider) share one undo step.
  let lastHistoryKey: string | null = null;
  let lastHistoryAt = 0;

  const forgetCoalesce = () => {
    lastHistoryKey = null;
    lastHistoryAt = 0;
  };

  const remember = (key?: string) => {
    const now = Date.now();
    const coalesce = key !== undefined && key === lastHistoryKey && now - lastHistoryAt < COALESCE_MS;
    lastHistoryKey = key ?? null;
    lastHistoryAt = now;
    if (coalesce) return;
    const snapshot = structuredClone(get().project);
    set((s) => ({
      past: [...s.past.slice(-(HISTORY_LIMIT - 1)), snapshot],
      future: [],
    }));
    sweepRemovedAssets(get());
  };

  return {
    project: createSeedProject(),
    selectedId: 'demo-wide',
    rightTab: 'audio',
    deckFilter: 'all',
    deckQuery: '',
    modal: null,
    contextMenu: null,
    cleanOutput: false,
    multiviewOpen: false,
    ftb: false,
    record: { status: 'idle', startedAt: null, paused: false, pausedAt: null },
    stream: { status: 'offline', startedAt: null, error: null, bitrateKbps: null },
    recordings: [],
    toasts: [],
    replay: { armed: false, markIn: null, markOut: null, clips: [] },
    past: [],
    future: [],

    setProjectName: (name) => {
      remember('project-name');
      set((s) => ({ project: { ...s.project, name } }));
    },
    setTransitionType: (type) => {
      remember('transition-type');
      set((s) => ({ project: { ...s.project, transitionType: type } }));
    },
    setTransitionDuration: (ms) => {
      remember('transition-duration');
      set((s) => ({
        project: { ...s.project, settings: { ...s.project.settings, transitionDurationMs: Math.min(4000, Math.max(100, Math.round(ms))) } },
      }));
    },
    setSettings: (patch) => {
      remember('settings');
      set((s) => ({ project: { ...s.project, settings: { ...s.project.settings, ...patch } } }));
    },

    setPreview: (id) => {
      const exists = get().project.inputs.some((i) => i.id === id);
      if (!exists) return;
      set((s) => ({ project: { ...s.project, previewId: id } }));
    },

    swapBuses: () => {
      const { previewId, programId } = get().project;
      if (!previewId) return null;
      set((s) => ({ project: { ...s.project, previewId: s.project.programId, programId: s.project.previewId } }));
      return { from: programId, to: previewId };
    },

    addInput: (input, select = true) => {
      remember();
      set((s) => {
        const inputs = [...s.project.inputs, input];
        return {
          project: {
            ...s.project,
            inputs,
            previewId: s.project.previewId ?? input.id,
            programId: s.project.programId ?? input.id,
          },
          selectedId: select ? input.id : s.selectedId,
        };
      });
    },

    insertInputAfter: (afterId, input) => {
      remember();
      set((s) => {
        const inputs = [...s.project.inputs];
        const idx = inputs.findIndex((i) => i.id === afterId);
        if (idx === -1) inputs.push(input);
        else inputs.splice(idx + 1, 0, input);
        return { project: { ...s.project, inputs }, selectedId: input.id };
      });
    },

    removeInput: (id) => {
      if (!get().project.inputs.some((input) => input.id === id)) return;
      remember();
      const before = get().project;
      set((s) => {
        const remaining = s.project.inputs.filter((i) => i.id !== id);
        const project: Project = {
          ...s.project,
          inputs: remaining.map((input) =>
            input.type === 'scene' && input.sceneLayers
              ? { ...input, sceneLayers: input.sceneLayers.filter((layer) => layer.inputId !== id) }
              : input,
          ),
          overlays: s.project.overlays.map((oid) => (oid === id ? null : oid)),
          overlayActive: s.project.overlayActive.map((active, i) => (s.project.overlays[i] === id ? false : active)),
          programId: s.project.programId === id ? null : s.project.programId,
          previewId: s.project.previewId === id ? null : s.project.previewId,
        };
        return {
          project: cleanProjectReferences(project),
          selectedId: s.selectedId === id ? null : s.selectedId,
        };
      });
      trackRemovedAssets(before, get());
    },

    updateInput: (id, patch, recordHistory = true) => {
      if (!get().project.inputs.some((input) => input.id === id)) return;
      if (recordHistory) remember(`input:${id}`);
      set((s) => ({
        project: {
          ...s.project,
          inputs: s.project.inputs.map((input) => {
            if (input.id !== id) return input;
            return typeof patch === 'function' ? patch(input) : { ...input, ...patch };
          }),
        },
      }));
    },

    reorderInput: (dragId, overId) => {
      const current = get().project.inputs;
      const from = current.findIndex((i) => i.id === dragId);
      const to = current.findIndex((i) => i.id === overId);
      if (dragId === overId || from === -1 || to === -1) return;
      remember();
      set((s) => {
        const inputs = [...s.project.inputs];
        const [moved] = inputs.splice(from, 1);
        inputs.splice(to, 0, moved);
        return { project: { ...s.project, inputs } };
      });
    },

    assignOverlay: (inputId, channel) => {
      remember();
      set((s) => {
        const overlays = s.project.overlays.map((id, i) => (i === channel ? inputId : id === inputId ? null : id));
        const overlayActive = s.project.overlayActive.map((active, i) => (overlays[i] === inputId ? true : overlays[i] ? active : false));
        return { project: { ...s.project, overlays, overlayActive } };
      });
    },

    toggleOverlay: (channel) =>
      set((s) => {
        if (!s.project.overlays[channel]) return {};
        const overlayActive = s.project.overlayActive.map((active, i) => (i === channel ? !active : active));
        return { project: { ...s.project, overlayActive } };
      }),

    clearOverlay: (channel) => {
      if (!get().project.overlays[channel]) return;
      remember();
      set((s) => {
        const overlays = s.project.overlays.map((id, i) => (i === channel ? null : id));
        const overlayActive = s.project.overlayActive.map((active, i) => (i === channel ? false : active));
        return { project: { ...s.project, overlays, overlayActive } };
      });
    },

    setSelectedId: (id) => set({ selectedId: id }),
    setRightTab: (tab) => set({ rightTab: tab }),
    setDeckFilter: (deckFilter) => set({ deckFilter }),
    setDeckQuery: (deckQuery) => set({ deckQuery }),
    openModal: (modal) => set({ modal, contextMenu: null }),
    closeModal: () => set({ modal: null }),
    setContextMenu: (menu) => set({ contextMenu: menu }),
    toggleCleanOutput: () => set((s) => ({ cleanOutput: !s.cleanOutput })),
    toggleMultiview: () => set((s) => ({ multiviewOpen: !s.multiviewOpen })),
    toggleFtb: () => set((s) => ({ ftb: !s.ftb })),

    pushToast: (message, tone = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
      window.setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4200);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    setRecord: (patch) => set((s) => ({ record: { ...s.record, ...patch } })),
    setStream: (patch) => set((s) => ({ stream: { ...s.stream, ...patch } })),
    addRecording: (clip) => set((s) => ({ recordings: [clip, ...s.recordings] })),
    removeRecording: (id) =>
      set((s) => {
        const clip = s.recordings.find((c) => c.id === id);
        if (clip) URL.revokeObjectURL(clip.url);
        return { recordings: s.recordings.filter((c) => c.id !== id) };
      }),

    setReplayArmed: (armed) => set((s) => ({ replay: { ...s.replay, armed } })),
    setReplayMarks: (markIn, markOut) => set((s) => ({ replay: { ...s.replay, markIn, markOut } })),
    addReplayMeta: (clip, input) =>
      set((s) => {
        const clips = [clip, ...s.replay.clips].slice(0, 12);
        const validClipIds = new Set(clips.map((item) => item.id));
        const inputs = [
          ...s.project.inputs.filter(
            (item) => item.type !== 'replay' || !item.replayClipId || validClipIds.has(item.replayClipId),
          ),
          input,
        ];
        return {
          replay: { ...s.replay, clips },
          project: cleanProjectReferences({ ...s.project, inputs }),
          selectedId: input.id,
        };
      }),

    undo: () => {
      const state = get();
      const previous = state.past[state.past.length - 1];
      if (!previous) return;
      forgetCoalesce();
      const project = mergeRestoredProject(previous, state.project);
      set({
        project,
        past: state.past.slice(0, -1),
        future: [structuredClone(state.project), ...state.future].slice(0, HISTORY_LIMIT),
        selectedId: project.inputs.some((input) => input.id === state.selectedId) ? state.selectedId : project.previewId,
      });
      trackRemovedAssets(state.project, get());
    },

    redo: () => {
      const state = get();
      const next = state.future[0];
      if (!next) return;
      forgetCoalesce();
      const project = mergeRestoredProject(next, state.project);
      set({
        project,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), structuredClone(state.project)],
        future: state.future.slice(1),
        selectedId: project.inputs.some((input) => input.id === state.selectedId) ? state.selectedId : project.previewId,
      });
      trackRemovedAssets(state.project, get());
    },

    resetHistory: () => {
      forgetCoalesce();
      set({ past: [], future: [] });
      sweepRemovedAssets(get());
    },

    resetAll: () => {
      forgetCoalesce();
      set({
        project: createSeedProject(),
        selectedId: 'demo-wide',
        rightTab: 'audio',
        deckFilter: 'all',
        deckQuery: '',
        modal: null,
        contextMenu: null,
        cleanOutput: false,
        multiviewOpen: false,
        ftb: false,
        record: { status: 'idle', startedAt: null, paused: false, pausedAt: null },
        stream: { status: 'offline', startedAt: null, error: null, bitrateKbps: null },
        recordings: [],
        toasts: [],
        replay: { armed: false, markIn: null, markOut: null, clips: [] },
        past: [],
        future: [],
      });
      sweepRemovedAssets(get());
    },
  };
});

// Finish cleanup for media that was removed before a page reload cleared the in-memory history.
sweepRemovedAssets(useStudio.getState());
