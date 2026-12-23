import { create } from 'zustand';
import { createSeedProject, makeDefaultTitle } from './seed';
import { normalizeProject, parseProject, projectWithoutLiveInputs, serializeProject } from '../lib/project';
import { clearAllMedia, clearMedia } from '../lib/media';
import { downloadBlob, uid } from '../lib/utils';
import type { InputDef, Project, ReplayClip, StreamState, Toast, TransitionState, TransitionType } from '../types';

interface StoreState {
  project: Project;
  selectedInputId: string | null;
  rightTab: 'video' | 'audio' | 'title' | 'output';
  modal: 'add-input' | 'settings' | 'recordings' | 'stream' | 'shortcuts' | null;
  contextMenu: { x: number; y: number; inputId: string } | null;
  transition: TransitionState | null;
  ftb: number;
  recording: boolean;
  recordingStartedAt: number | null;
  clips: ReplayClip[];
  cleanOutput: boolean;
  stream: StreamState;
  toasts: Toast[];
  historyPast: Project[];
  historyFuture: Project[];
  setProject: (project: Project, recordHistory?: boolean) => void;
  updateProject: (patch: Partial<Project>, recordHistory?: boolean) => void;
  selectInput: (id: string | null) => void;
  setRightTab: (tab: StoreState['rightTab']) => void;
  setModal: (modal: StoreState['modal']) => void;
  setContextMenu: (menu: StoreState['contextMenu']) => void;
  setTransition: (transition: TransitionState | null) => void;
  setFtb: (level: number) => void;
  setRecording: (recording: boolean) => void;
  addClip: (clip: ReplayClip) => void;
  removeClip: (id: string) => void;
  setStream: (patch: Partial<StreamState>) => void;
  toast: (message: string, tone?: Toast['tone']) => void;
  dismissToast: (id: string) => void;
  undo: () => void;
  redo: () => void;
  newProject: () => void;
  saveProject: () => void;
  openProject: (raw: string) => void;
  addInput: (input: InputDef) => void;
  removeInput: (id: string) => void;
  renameInput: (id: string, name: string) => void;
  updateInput: (id: string, patch: Partial<InputDef>) => void;
  setPreview: (id: string) => void;
  setProgram: (id: string) => void;
  addScene: () => void;
  deleteScene: (id: string) => void;
  assignOverlay: (slot: number, inputId: string | null) => void;
  toggleOverlay: (slot: number) => void;
  addSceneLayer: (sceneId: string, inputId: string) => void;
  removeSceneLayer: (sceneId: string, layerId: string) => void;
  updateSceneLayer: (sceneId: string, layerId: string, patch: Partial<import('../types').LayerDef>) => void;
  setMasterVolume: (volume: number) => void;
  setAutoFollow: (enabled: boolean) => void;
}

function snapshot(project: Project): Project {
  return structuredClone(project);
}

export const useStore = create<StoreState>((set, get) => ({
  project: createSeedProject(),
  selectedInputId: null,
  rightTab: 'video',
  modal: null,
  contextMenu: null,
  transition: null,
  ftb: 0,
  recording: false,
  recordingStartedAt: null,
  clips: [],
  cleanOutput: false,
  stream: { status: 'idle', startedAt: null, error: null, bitrateKbps: 0 },
  toasts: [],
  historyPast: [],
  historyFuture: [],
  setProject: (project, recordHistory = false) => set((state) => ({
    project,
    historyPast: recordHistory ? [...state.historyPast.slice(-39), snapshot(state.project)] : state.historyPast,
    historyFuture: recordHistory ? [] : state.historyFuture,
  })),
  updateProject: (patch, recordHistory = false) => {
    const next = { ...get().project, ...patch, updatedAt: Date.now() };
    get().setProject(next, recordHistory);
  },
  selectInput: (id) => set({ selectedInputId: id }),
  setRightTab: (rightTab) => set({ rightTab }),
  setModal: (modal) => set({ modal }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setTransition: (transition) => set({ transition }),
  setFtb: (ftb) => set({ ftb }),
  setRecording: (recording) => set({ recording, recordingStartedAt: recording ? Date.now() : null }),
  addClip: (clip) => set((state) => {
    const keep = [clip, ...state.clips].slice(0, 12);
    const keepIds = new Set(keep.map((item) => item.id));
    for (const old of state.clips) {
      if (!keepIds.has(old.id) && old.url) URL.revokeObjectURL(old.url);
    }
    return { clips: keep };
  }),
  removeClip: (id) => set((state) => {
    const clip = state.clips.find((item) => item.id === id);
    if (clip?.url) URL.revokeObjectURL(clip.url);
    return { clips: state.clips.filter((item) => item.id !== id) };
  }),
  setStream: (patch) => set((state) => ({ stream: { ...state.stream, ...patch } })),
  toast: (message, tone = 'info') => {
    const toast: Toast = { id: uid('toast'), message, tone, createdAt: Date.now() };
    set((state) => ({ toasts: [...state.toasts.slice(-4), toast] }));
    setTimeout(() => get().dismissToast(toast.id), 3800);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  undo: () => set((state) => {
    const previous = state.historyPast[state.historyPast.length - 1];
    if (!previous) return state;
    return {
      project: previous,
      historyPast: state.historyPast.slice(0, -1),
      historyFuture: [snapshot(state.project), ...state.historyFuture].slice(0, 40),
    };
  }),
  redo: () => set((state) => {
    const next = state.historyFuture[0];
    if (!next) return state;
    return {
      project: next,
      historyPast: [...state.historyPast, snapshot(state.project)].slice(-40),
      historyFuture: state.historyFuture.slice(1),
    };
  }),
  newProject: () => {
    clearAllMedia();
    const project = createSeedProject();
    set({ project, selectedInputId: null, historyPast: [], historyFuture: [], transition: null, ftb: 0 });
    get().toast('New project created', 'success');
  },
  saveProject: () => {
    const project = projectWithoutLiveInputs(get().project);
    const blob = new Blob([serializeProject(project)], { type: 'application/json' });
    downloadBlob(blob, `${project.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'show'}.lumacast.json`);
    get().toast('Project saved', 'success');
  },
  openProject: (raw) => {
    const project = normalizeProject(parseProject(raw));
    clearAllMedia();
    set({ project, selectedInputId: null, historyPast: [], historyFuture: [], transition: null, ftb: 0 });
    get().toast('Project opened', 'success');
  },
  addInput: (input) => {
    const project = get().project;
    if (project.inputs.some((item) => item.id === input.id)) return;
    const next = { ...project, inputs: [...project.inputs, input], updatedAt: Date.now() };
    get().setProject(next, true);
    get().selectInput(input.id);
  },
  removeInput: (id) => {
    const project = get().project;
    const input = project.inputs.find((item) => item.id === id);
    if (!input) return;
    clearMedia(id);
    const assetId = input.assetId;
    if (assetId && !project.inputs.some((item) => item.id !== id && item.assetId === assetId)) {
      void import('../lib/idb').then(({ deleteAsset }) => deleteAsset(assetId)).catch(() => undefined);
    }
    const scenes = project.scenes.filter((scene) => scene.id !== id);
    const inputs = project.inputs.filter((item) => item.id !== id).map((item) => item);
    const ids = new Set(inputs.map((item) => item.id));
    const first = inputs[0]?.id ?? '';
    const next: Project = {
      ...project,
      inputs,
      scenes: scenes.map((scene) => ({ ...scene, layers: scene.layers.filter((layer) => ids.has(layer.inputId)) })),
      overlays: project.overlays.map((slot) => ({
        ...slot,
        inputId: slot.inputId && ids.has(slot.inputId) ? slot.inputId : null,
        active: slot.active && !!slot.inputId && ids.has(slot.inputId),
      })),
      previewId: ids.has(project.previewId) ? project.previewId : first,
      programId: ids.has(project.programId) ? project.programId : first,
      updatedAt: Date.now(),
    };
    get().setProject(next, true);
    if (get().selectedInputId === id) get().selectInput(null);
    get().toast(`${input.name} removed`, 'info');
  },
  renameInput: (id, name) => {
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) return;
    get().updateInput(id, { name: trimmed });
  },
  updateInput: (id, patch) => {
    const project = get().project;
    const next = {
      ...project,
      inputs: project.inputs.map((input) => input.id === id ? { ...input, ...patch } : input),
      scenes: project.scenes.map((scene) => scene.id === id && patch.name
        ? { ...scene, name: patch.name }
        : scene),
      updatedAt: Date.now(),
    };
    get().setProject(next);
  },
  setPreview: (id) => set((state) => ({ project: { ...state.project, previewId: id, updatedAt: Date.now() } })),
  setProgram: (id) => set((state) => ({ project: { ...state.project, programId: id, updatedAt: Date.now() } })),
  addScene: () => {
    const project = get().project;
    const id = uid('scene');
    const scene = {
      id,
      name: `Scene ${project.scenes.length + 1}`,
      layers: [],
      createdAt: Date.now(),
    };
    const input: InputDef = {
      id,
      name: scene.name,
      type: 'scene',
      sceneId: id,
      volume: 0.8,
      muted: false,
      solo: false,
      hasAudio: false,
      createdAt: Date.now(),
    };
    get().setProject({
      ...project,
      scenes: [...project.scenes, scene],
      inputs: [...project.inputs, input],
      updatedAt: Date.now(),
    }, true);
    get().selectInput(id);
  },
  deleteScene: (id) => get().removeInput(id),
  assignOverlay: (slot, inputId) => set((state) => ({
    project: {
      ...state.project,
      overlays: state.project.overlays.map((overlay, index) => index === slot
        ? { ...overlay, inputId, active: inputId ? overlay.active : false }
        : overlay),
      updatedAt: Date.now(),
    },
  })),
  toggleOverlay: (slot) => set((state) => ({
    project: {
      ...state.project,
      overlays: state.project.overlays.map((overlay, index) => index === slot
        ? { ...overlay, active: overlay.inputId ? !overlay.active : false }
        : overlay),
      updatedAt: Date.now(),
    },
  })),
  addSceneLayer: (sceneId, inputId) => {
    const project = get().project;
    const scene = project.scenes.find((item) => item.id === sceneId);
    if (!scene || scene.layers.some((layer) => layer.inputId === inputId)) return;
    const nextScene = {
      ...scene,
      layers: [...scene.layers, { id: uid('layer'), inputId, preset: 'full' as const, x: 0, y: 0, width: 1, height: 1, opacity: 1 }],
    };
    get().setProject({
      ...project,
      scenes: project.scenes.map((item) => item.id === sceneId ? nextScene : item),
      updatedAt: Date.now(),
    }, true);
  },
  removeSceneLayer: (sceneId, layerId) => {
    const project = get().project;
    get().setProject({
      ...project,
      scenes: project.scenes.map((scene) => scene.id === sceneId
        ? { ...scene, layers: scene.layers.filter((layer) => layer.id !== layerId) }
        : scene),
      updatedAt: Date.now(),
    }, true);
  },
  updateSceneLayer: (sceneId, layerId, patch) => {
    const project = get().project;
    get().setProject({
      ...project,
      scenes: project.scenes.map((scene) => scene.id === sceneId
        ? {
            ...scene,
            layers: scene.layers.map((layer) => layer.id === layerId ? { ...layer, ...patch } : layer),
          }
        : scene),
      updatedAt: Date.now(),
    });
  },
  setMasterVolume: (masterVolume) => set((state) => ({
    project: { ...state.project, settings: { ...state.project.settings, masterVolume }, updatedAt: Date.now() },
  })),
  setAutoFollow: (autoFollow) => set((state) => ({
    project: { ...state.project, settings: { ...state.project.settings, autoFollow }, updatedAt: Date.now() },
  })),
}));

export { makeDefaultTitle };
export type { TransitionType };