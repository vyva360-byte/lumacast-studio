import { useEffect, useRef, useState } from 'react';
import { CircleHelp, Keyboard, Radio, Save, Undo2, Redo2, MonitorPlay, FolderOpen, FilePlus2, Tv, Settings } from 'lucide-react';
import { useStore } from './state/store';
import { useUiStore } from './state/uiStore';
import { formatTimecode, isEditableTarget } from './lib/utils';
import { audioEngine } from './audio/AudioEngine';
import { AudioUnlock } from './AudioUnlock';
import { MediaRestorer } from './MediaRestorer';
import { AddInputDialog } from './components/AddInputDialog';
import { OverlayPanel } from './components/OverlayPanel';
import { ContextMenu } from './components/ContextMenu';
import { InputDeck } from './components/InputDeck';
import { Inspector } from './components/Inspector';
import { Mixer } from './components/Mixer';
import { Monitors } from './components/Monitors';
import { OutputDialog } from './components/OutputDialog';
import { ReplayPanel } from './components/ReplayPanel';
import { ScenesPanel } from './components/ScenesPanel';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { StreamDialog } from './components/StreamDialog';
import { useStudioEngine } from './engine/StudioEngine';

export default function App() {
  const engine = useStudioEngine();
  const modal = useStore((state) => state.modal);
  const setModal = useStore((state) => state.setModal);
  const recording = useStore((state) => state.recording);
  const recordingStartedAt = useStore((state) => state.recordingStartedAt);
  const project = useStore((state) => state.project);
  const contextMenu = useStore((state) => state.contextMenu);
  const setContextMenu = useStore((state) => state.setContextMenu);
  const openProject = useStore((state) => state.openProject);
  const saveProject = useStore((state) => state.saveProject);
  const newProject = useStore((state) => state.newProject);
  const addInput = useStore((state) => state.addInput);
  const toast = useStore((state) => state.toast);
  const undo = useStore((state) => state.undo);
  const redo = useStore((state) => state.redo);
  const [clock, setClock] = useState(Date.now());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.key === ' ') {
        event.preventDefault();
        engine.startTransition(project.previewId);
      }
      if (event.key === 'Enter' && event.ctrlKey) {
        event.preventDefault();
        if (recording) engine.stopRecording(); else void engine.startRecording();
      }
      if (event.key.toLowerCase() === 'f' && event.ctrlKey) {
        event.preventDefault();
        useStore.getState().setFtb(useStore.getState().ftb > 0 ? 0 : 1);
      }
      if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
      }
      if (event.key === 'Escape') {
        setModal(null);
        setContextMenu(null);
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && /^[1-9]$/.test(event.key)) {
        const { inputFilter, inputQuery } = useUiStore.getState();
        const visible = project.inputs.filter((input) => {
          const matchesFilter = inputFilter === 'all'
            || (inputFilter === 'live' && ['camera', 'screen', 'replay'].includes(input.type))
            || (inputFilter === 'media' && ['video', 'image', 'audio'].includes(input.type))
            || (inputFilter === 'graphics' && ['title', 'color', 'demo'].includes(input.type))
            || (inputFilter === 'scenes' && input.type === 'scene');
          return matchesFilter && (!inputQuery || input.name.toLowerCase().includes(inputQuery.toLowerCase()));
        });
        const input = visible[Number(event.key) - 1];
        if (input) engine.startTransition(input.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [engine, project.inputs, project.previewId, recording, redo, setContextMenu, setModal, undo]);

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [setContextMenu]);

  const handleOpen = async (file: File | undefined) => {
    if (!file) return;
    try {
      openProject(await file.text());
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not open project', 'error');
    }
  };

  const handleFiles = async (files: FileList | null) => {
    const inputs = await filesToInputs(files);
    for (const input of inputs) addInput(input);
    if (inputs.length) toast(`${inputs.length} media input${inputs.length === 1 ? '' : 's'} added`, 'success');
    else toast('No supported media files found', 'warn');
    for (const input of inputs) {
      if (input.assetId) {
        const { attachMediaById } = await import('./lib/media');
        void attachMediaById(input);
      }
    }
  };

  const recordingTime = recording && recordingStartedAt ? (clock - recordingStartedAt) / 1000 : 0;

  return (
    <div className={`app-shell ${dragActive ? 'drag-active' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragActive(true); }}
      onDragLeave={(event) => { if (event.currentTarget === event.target) setDragActive(false); }}
      onDrop={(event) => { event.preventDefault(); setDragActive(false); void handleFiles(event.dataTransfer.files); }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><Tv size={16} /></span>
          <div>
            <strong>LumaCast</strong>
            <span>STUDIO</span>
          </div>
        </div>
        <nav className="menu-bar" aria-label="Project menu">
          <button onClick={newProject}><FilePlus2 size={14} />New</button>
          <button onClick={() => fileInputRef.current?.click()}><FolderOpen size={14} />Open</button>
          <button onClick={saveProject}><Save size={14} />Save</button>
          <button onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={14} /></button>
          <button onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={14} /></button>
          <input ref={fileInputRef} type="file" accept=".lumacast,.json" hidden onChange={(event) => void handleOpen(event.target.files?.[0])} />
        </nav>
        <div className="topbar-status">
          <span className="status-pill"><span className="status-dot" />PROGRAM</span>
          <span className="timecode">{formatTimecode(recordingTime || clock / 1000, project.settings.fps)}</span>
          <button className="icon-btn" onClick={() => setModal('shortcuts')} title="Keyboard shortcuts"><Keyboard size={15} /></button>
          <button className="icon-btn" onClick={() => setModal('settings')} title="Settings"><Settings size={15} /></button>
          <button className="icon-btn" onClick={() => setModal('shortcuts')} title="Help"><CircleHelp size={15} /></button>
        </div>
      </header>

      <main className="workspace">
        <div className="workspace-top">
          <section className="monitors-panel">
            <Monitors engine={engine} />
          </section>
          <aside className="right-panel">
            <div className="right-tabs" role="tablist" aria-label="Inspector">
              {(['video', 'audio', 'title', 'output'] as const).map((tab) => (
                <button key={tab} className={useStore.getState().rightTab === tab ? 'active' : ''} onClick={() => useStore.getState().setRightTab(tab)} role="tab" aria-selected={useStore.getState().rightTab === tab}>
                  {tab[0].toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
            <Inspector />
          </aside>
        </div>

        <section className="control-deck">
          <div className="deck-scenes">
            <ScenesPanel engine={engine} />
            <OverlayPanel />
          </div>
          <div className="deck-inputs">
            <InputDeck engine={engine} onAdd={() => setModal('add-input')} />
          </div>
          <div className="deck-output">
            <div className="output-buttons">
              <button className={`record-btn ${recording ? 'recording' : ''}`} onClick={() => recording ? engine.stopRecording() : void engine.startRecording()}>
                <Radio size={14} />
                <span>{recording ? 'Stop Rec' : 'Record'}</span>
              </button>
              <button className="btn" onClick={() => setModal('recordings')}>Replay</button>
              <button className="btn" onClick={engine.openCleanOutput}><MonitorPlay size={14} />Output</button>
              <button className="btn" onClick={() => setModal('stream')}><Radio size={14} />Stream</button>
            </div>
            <Mixer />
          </div>
        </section>

        <section className="replay-strip">
          <ReplayPanel engine={engine} />
        </section>
      </main>

      <div className="toast-stack" aria-live="polite">
        {useStore((state) => state.toasts).map((item) => (
          <div key={item.id} className={`toast ${item.tone}`}>{item.message}</div>
        ))}
      </div>

      {modal === 'add-input' && <AddInputDialog onClose={() => setModal(null)} onFiles={(files) => void handleFiles(files)} />}
      {modal === 'settings' && <OutputDialog onClose={() => setModal(null)} />}
      {modal === 'recordings' && <ReplayPanel engine={engine} modal onClose={() => setModal(null)} />}
      {modal === 'stream' && <StreamDialog engine={engine} onClose={() => setModal(null)} />}
      {modal === 'shortcuts' && <ShortcutsDialog onClose={() => setModal(null)} />}
      {contextMenu && <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />}
      <MediaRestorer />
      <AudioUnlock />
    </div>
  );
}

async function filesToInputs(files: FileList | null): Promise<InputDef[]> {
  if (!files) return [];
  const { putAsset } = await import('./lib/idb');
  const inputs: InputDef[] = [];
  for (const file of Array.from(files)) {
    const type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : null;
    if (!type) continue;
    const assetId = uid('asset');
    await putAsset(assetId, file);
    inputs.push({
      id: uid(type),
      name: file.name.replace(/\.[^.]+$/, ''),
      type,
      assetId,
      fileName: file.name,
      mime: file.type,
      volume: type === 'audio' ? 0.85 : 0.8,
      muted: false,
      solo: false,
      hasAudio: type === 'video' || type === 'audio',
      loop: true,
      playbackRate: 1,
      createdAt: Date.now(),
    });
  }
  return inputs;
}

import type { InputDef } from './types';
import { uid } from './lib/utils';
import { audioEngine as _audioEngine } from './audio/AudioEngine';