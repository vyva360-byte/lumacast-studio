import { create } from 'zustand';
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
  updateInput: (id: string, patch: Partial<InputDef> | ((input: InputDef) => InputDef)) => void;
  reorderInput: (dragId: string, overId: string) => void;

  assignOverlay: (inputId: string, channel: number) => void;
  toggleOverlay: (channel: number) => void;
  clearOverlay: (channel: number) => void;

  setSelectedId: (id: string | null) => void;
  setRightTab: (tab: RightTab) => void;
  setDeckFilter: (filter: DeckFilter) => void;
  openModal: (modal: ModalName) => void;
  closeModal: () => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  toggleCleanOutput: () => void;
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
}

export type StudioStore = StudioState & StudioActions;

export const useStudio = create<StudioStore>((set, get) => ({
  project: createSeedProject(),
  selectedId: 'demo-wide',
  rightTab: 'audio',
  deckFilter: 'all',
  modal: null,
  contextMenu: null,
  cleanOutput: false,
  ftb: false,
  record: { status: 'idle', startedAt: null },
  stream: { status: 'offline', startedAt: null, error: null, bitrateKbps: null },
  recordings: [],
  toasts: [],
  replay: { armed: false, markIn: null, markOut: null, clips: [] },

  setProjectName: (name) => set((s) => ({ project: { ...s.project, name } })),
  setTransitionType: (type) => set((s) => ({ project: { ...s.project, transitionType: type } })),
  setTransitionDuration: (ms) =>
    set((s) => ({
      project: { ...s.project, settings: { ...s.project.settings, transitionDurationMs: Math.min(4000, Math.max(100, Math.round(ms))) } },
    })),
  setSettings: (patch) =>
    set((s) => ({ project: { ...s.project, settings: { ...s.project.settings, ...patch } } })),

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

  addInput: (input, select = true) =>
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
    }),

  insertInputAfter: (afterId, input) =>
    set((s) => {
      const inputs = [...s.project.inputs];
      const idx = inputs.findIndex((i) => i.id === afterId);
      if (idx === -1) inputs.push(input);
      else inputs.splice(idx + 1, 0, input);
      return { project: { ...s.project, inputs }, selectedId: input.id };
    }),

  removeInput: (id) =>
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
    }),

  updateInput: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        inputs: s.project.inputs.map((input) => {
          if (input.id !== id) return input;
          return typeof patch === 'function' ? patch(input) : { ...input, ...patch };
        }),
      },
    })),

  reorderInput: (dragId, overId) =>
    set((s) => {
      if (dragId === overId) return {};
      const inputs = [...s.project.inputs];
      const from = inputs.findIndex((i) => i.id === dragId);
      const to = inputs.findIndex((i) => i.id === overId);
      if (from === -1 || to === -1) return {};
      const [moved] = inputs.splice(from, 1);
      inputs.splice(to, 0, moved);
      return { project: { ...s.project, inputs } };
    }),

  assignOverlay: (inputId, channel) =>
    set((s) => {
      const overlays = s.project.overlays.map((id, i) => (i === channel ? inputId : id === inputId ? null : id));
      const overlayActive = s.project.overlayActive.map((active, i) => (overlays[i] === inputId ? true : overlays[i] ? active : false));
      return { project: { ...s.project, overlays, overlayActive } };
    }),

  toggleOverlay: (channel) =>
    set((s) => {
      if (!s.project.overlays[channel]) return {};
      const overlayActive = s.project.overlayActive.map((active, i) => (i === channel ? !active : active));
      return { project: { ...s.project, overlayActive } };
    }),

  clearOverlay: (channel) =>
    set((s) => {
      const overlays = s.project.overlays.map((id, i) => (i === channel ? null : id));
      const overlayActive = s.project.overlayActive.map((active, i) => (i === channel ? false : active));
      return { project: { ...s.project, overlays, overlayActive } };
    }),

  setSelectedId: (id) => set({ selectedId: id }),
  setRightTab: (tab) => set({ rightTab: tab }),
  setDeckFilter: (deckFilter) => set({ deckFilter }),
  openModal: (modal) => set({ modal, contextMenu: null }),
  closeModal: () => set({ modal: null }),
  setContextMenu: (menu) => set({ contextMenu: menu }),
  toggleCleanOutput: () => set((s) => ({ cleanOutput: !s.cleanOutput })),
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

  resetAll: () =>
    set({
      project: createSeedProject(),
      selectedId: 'demo-wide',
      rightTab: 'audio',
      deckFilter: 'all',
      modal: null,
      contextMenu: null,
      cleanOutput: false,
      ftb: false,
      record: { status: 'idle', startedAt: null },
      stream: { status: 'offline', startedAt: null, error: null, bitrateKbps: null },
      recordings: [],
      toasts: [],
      replay: { armed: false, markIn: null, markOut: null, clips: [] },
    }),
}));
