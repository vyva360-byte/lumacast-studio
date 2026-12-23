import { useState } from 'react';
import { useStore } from '../state/store';
import type { InputDef } from '../types';
import { uid } from '../lib/utils';

interface AddInputDialogProps {
  onClose: () => void;
  onFiles: (files: FileList | null) => void;
}

export function AddInputDialog({ onClose, onFiles }: AddInputDialogProps) {
  const addInput = useStore((state) => state.addInput);
  const [kind, setKind] = useState<'media' | 'camera' | 'screen' | 'color' | 'title' | 'demo'>('media');
  const [color, setColor] = useState('#112233');
  const [titleKind, setTitleKind] = useState<'lower' | 'score' | 'ticker' | 'ident'>('lower');
  const [titleText, setTitleText] = useState('Your Name');
  const [subtitle, setSubtitle] = useState('LIVE FROM THE STUDIO');
  const [demo, setDemo] = useState<'wide' | 'skyline' | 'guest' | 'bars' | 'countdown' | 'virtual'>('wide');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (input: InputDef) => {
    addInput(input);
    onClose();
  };

  const handleCamera = async () => {
    setError(null);
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const id = uid('camera');
      const input: InputDef = {
        id,
        name: `Camera ${useStore.getState().project.inputs.filter((item) => item.type === 'camera').length + 1}`,
        type: 'camera',
        volume: 0.85,
        muted: false,
        solo: false,
        hasAudio: true,
        createdAt: Date.now(),
      };
      const { attachStream } = await import('../lib/media');
      addInput(input);
      attachStream(input, stream);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera permission was denied');
    } finally {
      setBusy(false);
    }
  };

  const handleScreen = async () => {
    setError(null);
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const id = uid('screen');
      const input: InputDef = {
        id,
        name: `Screen ${useStore.getState().project.inputs.filter((item) => item.type === 'screen').length + 1}`,
        type: 'screen',
        volume: 0.8,
        muted: false,
        solo: false,
        hasAudio: true,
        createdAt: Date.now(),
      };
      const { attachStream } = await import('../lib/media');
      addInput(input);
      attachStream(input, stream);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Screen capture was cancelled');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal add-input-modal" role="dialog" aria-modal="true" aria-label="Add input" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <div>
            <p className="eyebrow">SOURCE</p>
            <h2>Add Input</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="source-tabs" role="tablist" aria-label="Input type">
          {(['media', 'camera', 'screen', 'color', 'title', 'demo'] as const).map((item) => (
            <button key={item} className={`source-tab ${kind === item ? 'active' : ''}`} onClick={() => setKind(item)} role="tab" aria-selected={kind === item}>
              {item === 'media' ? 'Media' : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <div className="modal-body">
          {kind === 'media' && (
            <label className="file-drop">
              <input type="file" multiple accept="video/*,image/*,audio/*" onChange={(event) => { onFiles(event.target.files); onClose(); }} />
              <strong>Drop media here or click to browse</strong>
              <span>Video, image, and audio files stay in this browser.</span>
            </label>
          )}
          {kind === 'camera' && (
            <div className="permission-card">
              <h3>Camera + Microphone</h3>
              <p>Allow browser access to create a live camera input. Video is muted locally to avoid feedback; use the mixer to send its audio to Program.</p>
              <button className="btn btn-accent" disabled={busy} onClick={handleCamera}>{busy ? 'Requesting…' : 'Add Camera'}</button>
            </div>
          )}
          {kind === 'screen' && (
            <div className="permission-card">
              <h3>Screen / Window</h3>
              <p>Choose a display, window, or browser tab. Audio capture depends on your browser and operating system.</p>
              <button className="btn btn-accent" disabled={busy} onClick={handleScreen}>{busy ? 'Requesting…' : 'Add Screen'}</button>
            </div>
          )}
          {kind === 'color' && (
            <div className="form-grid">
              <label className="field">
                <span>Colour</span>
                <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
              </label>
              <button className="btn btn-accent" onClick={() => add({
                id: uid('color'), name: `Colour ${useStore.getState().project.inputs.filter((item) => item.type === 'color').length + 1}`,
                type: 'color', color, volume: 0.8, muted: true, solo: false, hasAudio: false, createdAt: Date.now(),
              })}>Add Colour</button>
            </div>
          )}
          {kind === 'title' && (
            <div className="form-grid">
              <label className="field">
                <span>Template</span>
                <select value={titleKind} onChange={(event) => setTitleKind(event.target.value as typeof titleKind)}>
                  <option value="lower">Lower Third</option>
                  <option value="score">Scoreboard</option>
                  <option value="ticker">Ticker</option>
                  <option value="ident">Corner Ident</option>
                </select>
              </label>
              <label className="field">
                <span>Main text</span>
                <input value={titleText} onChange={(event) => setTitleText(event.target.value)} maxLength={80} />
              </label>
              <label className="field">
                <span>Secondary text</span>
                <input value={subtitle} onChange={(event) => setSubtitle(event.target.value)} maxLength={100} />
              </label>
              <button className="btn btn-accent" onClick={() => add({
                id: uid('title'),
                name: `${titleKind[0].toUpperCase() + titleKind.slice(1)}: ${titleText}`,
                type: 'title',
                volume: 0.8,
                muted: true,
                solo: false,
                hasAudio: false,
                title: {
                  kind: titleKind,
                  style: 'bold',
                  heading: titleText,
                  subheading: subtitle,
                  home: 'HOME',
                  away: 'AWAY',
                  homeScore: 0,
                  awayScore: 0,
                  accent: '#c8f560',
                },
                createdAt: Date.now(),
              })}>Add Title</button>
            </div>
          )}
          {kind === 'demo' && (
            <div className="form-grid">
              <label className="field">
                <span>Demo feed</span>
                <select value={demo} onChange={(event) => setDemo(event.target.value as typeof demo)}>
                  <option value="wide">Studio Wide</option>
                  <option value="skyline">City Skyline</option>
                  <option value="guest">Remote Guest</option>
                  <option value="bars">Colour Bars</option>
                  <option value="countdown">Countdown</option>
                  <option value="virtual">Virtual Set</option>
                </select>
              </label>
              <button className="btn btn-accent" onClick={() => add({
                id: uid('demo'),
                name: `Demo: ${demo}`,
                type: 'demo',
                demoKind: demo,
                volume: 0.8,
                muted: false,
                solo: false,
                hasAudio: false,
                createdAt: Date.now(),
              })}>Add Demo</button>
            </div>
          )}
          {error && <p className="error-text" role="alert">{error}</p>}
        </div>
      </section>
    </div>
  );
}

export async function filesToInputs(files: FileList | null): Promise<InputDef[]> {
  if (!files) return [];
  const { putAsset } = await import('../lib/idb');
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